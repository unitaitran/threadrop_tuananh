import test from 'node:test';
import assert from 'node:assert/strict';
import { launchChromium } from './playwright-browser.mjs';
const origin = process.env.STORE_ORIGIN || 'http://localhost:5180';
const settings = { shopName: 'Threadrop', chatEnabled: false, announcementText: 'Configured announcement', heroTag: 'Default tag', heroKicker: 'Default kicker', heroTitle: 'Configured fallback', heroText: 'Fallback description', heroCta: 'Explore', heroImageUrl: null };
const banners = [1, 2].map(id => ({ id, title: `Banner ${id}`, text: `Description ${id}`, tag: `Tag ${id}`, kicker: `Kicker ${id}`, ctaText: `CTA ${id}`, ctaLink: `/shop?test=${id}`, imageUrl: '/drop01/mockups/rootbound-lantern_mockup_front.jpg', mobileImageUrl: null }));

async function waitForHomeResources(page) {
  // The load event can precede the catalog-backed React render.
  await page.locator('#home-order-info').waitFor();
  await page.evaluate(async () => {
    await document.fonts.ready;
    const images = [...document.images];
    images.forEach(image => { image.loading = 'eager'; });
    await Promise.all(images.filter(image => image.getAttribute('src')).map(image => image.decode()));
  });
  await page.waitForLoadState('networkidle');
}

for (const [label, desktop, mobile] of [['mobile-only', false, true], ['desktop-only', true, false], ['both', true, true], ['neither', false, false]]) {
  test(`Banner images: ${label} at mobile and desktop breakpoints`, async () => {
    const browser = await launchChromium();
    const context = await browser.newContext();
    const page = await context.newPage();
    const desktopUrl = '/drop01/mockups/rootbound-lantern_mockup_front.jpg';
    const mobileUrl = '/drop01/mockups/cloud-in-a-cup_mockup_front.jpg';
    try {
      await page.route('**/api/**', route => {
        const path = new URL(route.request().url()).pathname;
        return route.fulfill({ json: path === '/api/home' ? { banners: [{ ...banners[0], imageUrl: desktop ? desktopUrl : null, mobileImageUrl: mobile ? mobileUrl : null }], collections: [] } : path === '/api/settings/public' ? settings : path === '/api/cart' ? { version: 1, lines: [] } : [] });
      });
      for (const width of [390, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        await page.goto(origin, { waitUntil: 'domcontentloaded' });
        await page.getByRole('heading', { name: 'Banner 1', exact: true }).waitFor();
        const image = page.locator('.tr-hero-photo');
        const visible = width <= 600 ? mobile || desktop : desktop;
        assert.equal(await image.isVisible(), visible, `${label} at ${width}px`);
        if (visible) {
          await image.scrollIntoViewIfNeeded();
          await image.evaluate(img => { img.loading = 'eager'; return img.decode(); });
          assert.equal(await image.evaluate(img => new URL(img.currentSrc).pathname), width <= 600 && mobile ? mobileUrl : desktopUrl);
          assert.equal(await image.evaluate(img => getComputedStyle(img).objectFit), 'cover');
        }
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
        // Drain lazy mockups before the next breakpoint navigation or teardown.
        await waitForHomeResources(page);
      }
    } finally { await context.close(); await browser.close(); }
  });
}

test('Home follows banner API order, carousel controls, reload, fallback, and DB navigation', async () => {
  const browser = await launchChromium();
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  let current = [...banners];
  const duplicateKeys = [];
  page.on('console', message => { if (/same key/.test(message.text())) duplicateKeys.push(message.text()); });
  try {
    await page.route('**/api/**', route => {
      const path = new URL(route.request().url()).pathname;
      const data = path === '/api/home' ? { banners: current, collections: [] } : path === '/api/settings/public' ? settings : path === '/api/filters' ? { aesthetics: ['Dark', 'Cute', 'Grunge', 'Y2K', 'Anime-inspired'] } : path === '/api/collections' ? [{ slug: 'real-collection', name: 'Real collection' }] : path === '/api/cart' ? { version: 1, lines: [] } : [];
      return route.fulfill({ json: data });
    });
    await page.goto(origin);
    await page.locator('.tr-hero').waitFor();
    assert.match(await page.locator('.tr-hero').textContent(), /Banner 1/);
    assert.equal(await page.locator('.tr-hero a').getAttribute('href'), '/shop?test=1');
    assert.equal(await page.locator('.tr-announcement').textContent(), settings.announcementText);
    const nav = page.getByRole('navigation', { name: 'Shop aesthetics', exact: true });
    for (const name of ['Dark', 'Cute', 'Grunge', 'Y2K', 'Anime-inspired', 'Real collection']) assert.equal(await nav.getByRole('link', { name, exact: true }).count(), 1);
    assert.equal(await nav.getByRole('link', { name: 'Archive Originals' }).count(), 0);
    await page.getByRole('button', { name: 'Go to banner 2' }).click();
    assert.match(await page.locator('.tr-hero').textContent(), /Banner 2/);
    await page.locator('.tr-hero').hover();
    await page.waitForTimeout(6300);
    assert.match(await page.locator('.tr-hero').textContent(), /Banner 2/);
    await page.mouse.move(0, 0);
    await page.waitForTimeout(6300);
    assert.match(await page.locator('.tr-hero').textContent(), /Banner 1/);
    current.reverse(); await page.reload();
    await page.getByRole('heading', { name: 'Banner 2', exact: true }).waitFor();
    current = [banners[1]]; await page.reload();
    await page.getByRole('heading', { name: 'Banner 2', exact: true }).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Go to banner 2' }).count(), 0);
    current = []; await page.reload();
    await page.getByRole('heading', { name: 'Configured fallback' }).waitFor();
    assert.match(await page.locator('.tr-hero').textContent(), /Fallback description/);
    assert.equal(await page.locator('.tr-hero a').getAttribute('href'), '/shop');
    assert.deepEqual(duplicateKeys, [], 'no duplicate React keys on the query-free Home route');
  } finally { await context.close(); await browser.close(); }
});

for (const display of ['Real collection', 'Old name before rename', '', 'Another primary collection']) test(`DB collection membership ignores display text: ${display || '(empty)'}`, async () => {
  const browser = await launchChromium();
  const context = await browser.newContext();
  const page = await context.newPage();
  try {
    await page.route('**/api/**', route => {
      const url = new URL(route.request().url());
      const path = url.pathname;
      const member = { id: 12, slug: 'live-tee', name: 'Live tee', type: 'Tee', collection: display, aesthetic: 'Cute', quickAdd: [], priceFrom: 38 };
      // Identical display text does not make this second product a member.
      const nonmember = { ...member, id: 13, slug: 'not-a-member', name: 'Not a member', collection: 'Real collection' };
      const data = path === '/api/products' ? (url.searchParams.has('collection') ? [member] : [member, nonmember]) : path === '/api/collections' ? [{ slug: 'real-collection', name: 'Real collection' }, { slug: 'secondary', name: 'Secondary collection' }] : path === '/api/filters' ? { aesthetics: ['Cute'] } : path === '/api/settings/public' ? settings : path === '/api/home' ? { banners: [], collections: [] } : path === '/api/cart' ? { version: 1, lines: [] } : [];
      return route.fulfill({ json: data });
    });
    await page.goto(origin);
    await waitForHomeResources(page);
    await page.getByRole('navigation', { name: 'Shop aesthetics', exact: true }).getByRole('link', { name: 'Real collection', exact: true }).click();
    await page.locator('.store-shop').waitFor();
    await page.getByRole('heading', { name: 'Live tee', exact: true }).waitFor({ timeout: 5000 });
    assert.equal(await page.locator('.store-product-card').count(), 1);
    assert.equal(await page.getByRole('heading', { name: 'Not a member', exact: true }).count(), 0);
    await page.getByRole('navigation', { name: 'Shop aesthetics', exact: true }).getByRole('link', { name: 'Secondary collection', exact: true }).click();
    // The old primary collection still contains Live tee during navigation.
    // Wait for the destination heading, not the retained product heading.
    await page.getByRole('heading', { name: 'Secondary collection', exact: true }).waitFor({ timeout: 5000 });
    await page.getByRole('heading', { name: 'Live tee', exact: true }).waitFor({ timeout: 5000 });
    assert.equal(await page.locator('.store-product-card').count(), 1, 'the same product also belongs to its secondary collection');
    assert.equal(await page.locator('.tr-footer').getByRole('link', { name: 'Cute', exact: true }).count(), 1);
    await page.route('**/api/filters', route => route.fulfill({ json: { aesthetics: [] } }));
    await page.reload();
    await page.locator('.tr-footer').getByRole('link', { name: 'Real collection', exact: true }).waitFor({ timeout: 3000 });
  } finally { await context.close(); await browser.close(); }
});
