// SEO regressions use an isolated Vite origin and explicit API fixtures only.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createServer, preview } from 'vite';
import { launchChromium, expectFixtureResponse, browserDiagnosticsSnapshot } from './playwright-browser.mjs';

const catalog = JSON.parse(await readFile(new URL('../src/store/catalog.sample.json', import.meta.url), 'utf8'));
// Every catalog name already carries the brand prefix (rename task t_700ba118), so
// the PDP title is the name itself and fixtures below can assert it verbatim.
const unbranded = catalog.products.filter(p => !/^Threadrop\s/i.test(p.name.trim()));
if (unbranded.length) throw new Error(`catalog fixtures lost their brand prefix: ${unbranded.map(p => p.slug).join(', ')}`);
const line = { variantId: 11, qty: 1 };
const quote = {
  lines: [{ ...line, slug: 'fixture-tee', productName: 'Fixture tee', blank: 'Classic tee', blankKind: 'Tee', color: 'Black', colorHex: '#171717', size: 'M', ageGroup: 'Adult', sku: 'FIXTURE-11', unitPrice: 29, lineTotal: 29, available: true }],
  subtotal: 29, discount: 0, shippingMethod: 'Standard', shipping: 5, taxRate: 0, tax: 0, total: 34,
  shippingOptions: [{ method: 'Standard', fee: 5, arrives: 'Dec 8–12' }], arrives: 'Dec 8–12',
};
let server, browser, origin;
const unexpected = [], pageErrors = [];

before(async () => {
  const root = fileURLToPath(new URL('../', import.meta.url));
  if (process.env.SEO_PRODUCTION_DIR) {
    server = await preview({ root, build: { outDir: process.env.SEO_PRODUCTION_DIR }, preview: { host: '127.0.0.1', port: 0, strictPort: true, proxy: {} } });
  } else {
    server = await createServer({ root, server: { host: '127.0.0.1', port: 0, strictPort: true, proxy: {} } });
    await server.listen();
  }
  origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  browser = await launchChromium();
});
after(async () => {
  try { await browser?.close(); } finally {
    if (server?.close) await server.close();
    else if (server) await new Promise((resolve, reject) => server.httpServer.close(error => error ? reject(error) : resolve()));
  }
});

// A title can settle before lazy modules, images or fonts. Drain this fixture
// before *every* document navigation and teardown instead of hiding ERR_ABORTED.
async function drain(page) {
  if (page.url() === 'about:blank') return;
  await page.waitForLoadState('load');
  await page.locator('.storefront-root').waitFor({ state: 'attached' });
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const images = [...document.images].filter(image => image.getClientRects().length && image.getAttribute('src'));
    for (const image of images) image.loading = 'eager';
    await Promise.all(images.map(image => image.decode()));
  });
  await page.waitForLoadState('networkidle');
}

async function capture(page, name) {
  await drain(page);
  await page.evaluate(async () => {
    // Cached SPA routes can settle metadata mid-entry-animation. Capture the
    // rendered end state without arbitrary sleeps or changing storefront CSS.
    await Promise.all(document.getAnimations()
      .filter(animation => Number.isFinite(animation.effect?.getComputedTiming().endTime))
      .map(animation => animation.finished));
  });
  await page.screenshot({ path: `${process.env.SEO_EVIDENCE_DIR}/${name}.png`, fullPage: true });
}

async function openPage({ width = 1440, holdProducts = false } = {}) {
  const context = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 1000 } });
  const held = new Map(), arrivals = new Map(), released = new Set();
  await context.addInitScript(() => {
    try { localStorage.setItem('tr_server_cart:guest', 'seo-fixture-only'); } catch { /* Opaque document. */ }
  });
  const page = await context.newPage();
  page.on('pageerror', error => pageErrors.push(error.message));
  await page.route('**/*', route => {
    const req = route.request(), url = new URL(req.url());
    if (url.origin !== origin) return route.abort();
    if (!url.pathname.startsWith('/api/')) return route.continue();
    const fixtures = {
      '/api/settings/public': { shopName: 'Threadrop', chatEnabled: false, statusLabels: {} },
      '/api/filters': { aesthetics: catalog.aesthetics.map(a => a.name) },
      '/api/collections': catalog.collections,
      '/api/catalog': catalog,
      '/api/home': { banners: [], collections: [] },
      '/api/cart': { version: 1, lines: [line] },
    };
    if (req.method() === 'GET' && Object.hasOwn(fixtures, url.pathname)) return route.fulfill({ json: fixtures[url.pathname] });
    if (req.method() === 'GET' && ['/api/products/missing-probe', '/api/products/error-probe'].includes(url.pathname)) {
      const status = url.pathname.endsWith('missing-probe') ? 404 : 503;
      expectFixtureResponse(req, status);
      if (holdProducts && !released.has(url.pathname)) {
        held.set(url.pathname, { route, status });
        arrivals.get(url.pathname)?.();
        return;
      }
      return route.fulfill({ status, json: { title: status === 404 ? 'Not found' : 'Fixture unavailable' } });
    }
    if (req.method() === 'POST' && url.pathname === '/api/cart/quote') {
      assert.deepEqual(req.postDataJSON().lines, [line]);
      return route.fulfill({ json: quote });
    }
    unexpected.push(`${req.method()} ${url.pathname}`);
    return route.fulfill({ status: 500, json: { title: 'Unhandled SEO fixture request' } });
  });
  const waitForProduct = path => held.has(path) ? Promise.resolve() : new Promise(resolve => arrivals.set(path, resolve));
  const releaseProduct = async path => {
    await waitForProduct(path);
    const { route, status } = held.get(path);
    released.add(path);
    held.delete(path);
    await route.fulfill({ status, json: { title: status === 404 ? 'Not found' : 'Fixture unavailable' } });
  };
  const goto = page.goto.bind(page);
  page.goto = async (...args) => {
    await drain(page);
    const response = await goto(...args);
    await drain(page);
    return response;
  };
  const close = context.close.bind(context);
  context.close = async () => {
    holdProducts = false;
    try {
      for (const path of held.keys()) await releaseProduct(path);
      await drain(page);
    } finally { await close(); }
  };
  return { context, page, waitForProduct, releaseProduct };
}
const canonicals = page => page.locator('head link[rel="canonical"]').evaluateAll(nodes => nodes.map(node => node.href));
async function titleIs(page, title) {
  await page.waitForFunction(expected => document.title === expected, title, { timeout: 5000 });
  assert.equal(await page.title(), title);
  // Catalog names already carry the brand, so no PDP title may repeat "Threadrop".
  assert.ok(!/threadrop[\s\S]*threadrop/i.test(title), `brand repeated in title: ${title}`);
}
async function enterCheckout(page) {
  await page.getByRole('button', { name: 'Checkout', exact: true }).click();
  await page.getByRole('heading', { name: 'Checkout', exact: true }).waitFor();
  await titleIs(page, 'Secure checkout — Threadrop');
}

test('equivalent storefront paths keep unique page titles', async () => {
  const { context, page } = await openPage();
  try {
    for (const [path, title] of [['/', 'Home'], ['/shop', 'Shop'], ['/shop/', 'Shop'], ['/SHOP/', 'Shop'], ['/bag', 'Bag'], ['/bag/', 'Bag'], ['/BAG/', 'Bag'], ['/track', 'Track'], ['/track/', 'Track']]) {
      await page.goto(`${origin}${path}`);
      await titleIs(page, `${title} — Threadrop`);
      assert.deepEqual(await canonicals(page), [`${origin}${path}`]);
    }
    const product = catalog.products[0];
    await page.goto(`${origin}/p/${product.slug}/`);
    // Catalog names are already branded ("Threadrop …"), so the title is the name itself.
    await titleIs(page, product.name);
  } finally { await context.close(); }
});

for (const width of [1440, 390]) {
  test(`same-document cached PDP recovery, pending/404/error and path equivalents (${width})`, async () => {
    const { context, page, waitForProduct, releaseProduct } = await openPage({ width, holdProducts: true });
    const states = [];
    try {
      const product = catalog.products.find(item => item.slug === 'rootbound-lantern');
      const second = catalog.products.find(item => item.slug === 'moss-hourglass');
      assert.ok(product && second, 'fixture includes both related valid previews');
      await page.goto(`${origin}/p/${product.slug}`);
      const documentId = await page.evaluate(() => {
        window.__seoDocument = crypto.randomUUID();
        return window.__seoDocument;
      });
      const metadataIs = async (path, title, noindex = false) => {
        await titleIs(page, title);
        assert.equal(await page.evaluate(() => location.pathname), path);
        assert.equal(await page.evaluate(() => window.__seoDocument), documentId, 'all recoveries retain the document and query cache');
        assert.deepEqual(await canonicals(page), [`${origin}${path}`]);
        assert.deepEqual(await page.locator('meta[name="robots"]').evaluateAll(nodes => nodes.map(node => node.content)), noindex ? ['noindex, follow'] : []);
        states.push(await page.evaluate(() => ({ path: location.pathname, title: document.title,
          canonical: [...document.querySelectorAll('link[rel="canonical"]')].map(node => node.href),
          robots: [...document.querySelectorAll('meta[name="robots"]')].map(node => node.content),
          documentId: window.__seoDocument, h1: document.querySelector('main h1')?.textContent ?? null })));
      };
      const spa = async path => {
        await drain(page);
        await page.evaluate(path => {
          history.pushState({}, '', path);
          window.dispatchEvent(new PopStateEvent('popstate'));
        }, path);
      };
      const shopLink = async () => {
        await drain(page);
        await page.locator('main').getByRole('link', { name: 'Shop', exact: true }).click();
        await metadataIs('/shop', 'Shop — Threadrop');
        await drain(page);
      };
      const productLink = async p => {
        await drain(page);
        await page.locator(`main a[href="/p/${p.slug}"]`).first().click();
        await page.getByRole('heading', { name: p.name, exact: true }).waitFor();
        await drain(page);
        await metadataIs(`/p/${p.slug}`, p.name);
      };
      await metadataIs(`/p/${product.slug}`, product.name);
      await spa('/p/missing-probe');
      await waitForProduct('/api/products/missing-probe');
      await page.getByLabel('Loading product', { exact: true }).waitFor();
      await metadataIs('/p/missing-probe', 'Design — Threadrop');
      await releaseProduct('/api/products/missing-probe');
      await page.getByRole('heading', { name: 'Nothing printed here.' }).waitFor();
      await drain(page);
      await metadataIs('/p/missing-probe', 'Page not found — Threadrop', true);
      if (process.env.SEO_EVIDENCE_DIR) {
        await mkdir(process.env.SEO_EVIDENCE_DIR, { recursive: true });
        await capture(page, `pdp404-transition-${width}`);
      }

      // These must be actual React Router links, not goto/reload: the catalog
      // is now cached and child/parent effects run in the production order.
      await shopLink();
      await productLink(product);
      await productLink(second);
      await spa(`/p/${product.slug}/`);
      await page.getByRole('heading', { name: product.name, exact: true }).waitFor();
      await drain(page);
      await metadataIs(`/p/${product.slug}/`, product.name);
      if (process.env.SEO_EVIDENCE_DIR) await capture(page, `pdp-recovery-${width}`);

      await spa('/p/error-probe');
      await waitForProduct('/api/products/error-probe');
      await page.getByLabel('Loading product', { exact: true }).waitFor();
      await metadataIs('/p/error-probe', 'Design — Threadrop');
      await releaseProduct('/api/products/error-probe');
      await page.getByRole('alert').getByText('We couldn’t load this product', { exact: true }).waitFor();
      await drain(page);
      await metadataIs('/p/error-probe', 'Design — Threadrop');
      await page.locator('main').getByRole('link', { name: 'Back to shop', exact: true }).click();
      await metadataIs('/shop', 'Shop — Threadrop');
      await productLink(product);

      await spa('/unknown-route');
      await page.getByRole('heading', { name: 'Nothing printed here.' }).waitFor();
      await drain(page);
      await metadataIs('/unknown-route', 'Threadrop — Wear your aesthetic', true);
      await shopLink();
      await productLink(product);
      if (process.env.SEO_EVIDENCE_DIR) await writeFile(`${process.env.SEO_EVIDENCE_DIR}/spa-metadata-${width}.json`, JSON.stringify(states, null, 2));
    } finally { await context.close(); }
  });
}

for (const width of [1440, 390]) {
  test(`cold catalog pending title is owned by the PDP (${width})`, async () => {
    const { context, page } = await openPage({ width });
    let heldCatalog, navigation, signalArrival;
    const arrived = new Promise(resolve => { signalArrival = resolve; });
    await page.route('**/api/catalog', route => { heldCatalog = route; signalArrival(); });
    try {
      navigation = page.goto(`${origin}/p/rootbound-lantern`);
      await arrived;
      await page.getByText('Loading this piece…', { exact: true }).waitFor();
      await titleIs(page, 'Design — Threadrop');
      await heldCatalog.fulfill({ json: catalog });
      heldCatalog = null;
      await navigation;
      await titleIs(page, 'Threadrop Rootbound Lantern');
      assert.deepEqual(await canonicals(page), [`${origin}/p/rootbound-lantern`]);
      assert.equal(await page.locator('meta[name="robots"]').count(), 0);
    } finally {
      if (heldCatalog) await heldCatalog.fulfill({ json: catalog });
      try { await navigation; } finally { await context.close(); }
    }
  });

  test(`mapped commerce PDP retains its resolved title on cached SPA recovery (${width})`, async () => {
    const { context, page } = await openPage({ width });
    const alias = catalog.products.find(product => product.slug === 'moss-hourglass');
    const commerce = {
      id: 99001, slug: 'fixture-tee', name: 'Fixture commerce tee', type: 'Tee', collection: 'Fixture collection',
      description: 'SEO fixture only', story: '', aesthetic: alias.aesthetic, tags: [], isNew: false,
      rating: 0, reviewCount: 0, images: [], blanks: [], variants: [],
    };
    await page.route('**/api/catalog', route => route.fulfill({ json: { ...catalog, products: catalog.products.map(product => product === alias ? { ...product, commerceSlug: commerce.slug } : product) } }));
    await page.route('**/api/products/fixture-tee', route => {
      assert.equal(route.request().method(), 'GET');
      return route.fulfill({ json: commerce });
    });
    await page.route('**/api/events', route => {
      assert.equal(route.request().method(), 'POST');
      assert.deepEqual(route.request().postDataJSON(), { type: 'view_item', productSlug: commerce.slug });
      return route.fulfill({ json: {} });
    });
    try {
      await page.goto(`${origin}/p/${alias.slug}`);
      const documentId = await page.evaluate(() => performance.timeOrigin);
      const resolved = async path => {
        await page.getByRole('heading', { name: commerce.name, exact: true }).waitFor();
        await drain(page);
        await titleIs(page, `${commerce.name} — Threadrop`);
        assert.deepEqual(await canonicals(page), [`${origin}${path}`]);
        assert.equal(await page.locator('meta[name="robots"]').count(), 0);
        assert.equal(await page.evaluate(() => performance.timeOrigin), documentId);
      };
      await resolved(`/p/${alias.slug}`);
      await page.locator('main').getByRole('link', { name: 'Shop', exact: true }).click();
      await titleIs(page, 'Shop — Threadrop');
      await drain(page);
      await page.locator(`main a[href="/p/${alias.slug}"]`).first().click();
      await resolved(`/p/${alias.slug}`);
      await page.evaluate(path => { history.pushState({}, '', path); dispatchEvent(new PopStateEvent('popstate')); }, `/p/${commerce.slug}/`);
      await page.waitForFunction(path => location.pathname === path, `/p/${commerce.slug}/`);
      await resolved(`/p/${commerce.slug}/`);
    } finally { await context.close(); }
  });
}

test('Bag → real Checkout button → Back to bag does not leak or duplicate canonical', async () => {
  const { context, page } = await openPage();
  try {
    await page.goto(`${origin}/bag`);
    await titleIs(page, 'Bag — Threadrop');
    assert.deepEqual(await canonicals(page), [`${origin}/bag`]);
    await enterCheckout(page);
    assert.deepEqual(await canonicals(page), [], 'unmounted StoreLayout removes its own link');
    await page.getByRole('link', { name: 'Back to bag', exact: true }).click();
    await titleIs(page, 'Bag — Threadrop');
    assert.deepEqual(await canonicals(page), [`${origin}/bag`]);
    await enterCheckout(page);
    assert.deepEqual(await canonicals(page), [], 'repeat mount/unmount remains clean');
  } finally { await context.close(); }
});

test('StoreLayout restores a borrowed canonical instead of deleting another owner link', async () => {
  const { context, page } = await openPage();
  try {
    await page.goto(`${origin}/checkout`);
    await titleIs(page, 'Secure checkout — Threadrop');
    await page.evaluate(() => {
      const link = document.createElement('link');
      link.rel = 'canonical'; link.setAttribute('href', '/checkout?owner=other'); link.id = 'other-owner';
      document.head.append(link);
    });
    await page.getByRole('link', { name: 'Back to bag', exact: true }).click();
    await titleIs(page, 'Bag — Threadrop');
    assert.deepEqual(await canonicals(page), [`${origin}/bag`]);
    await enterCheckout(page);
    assert.equal(await page.locator('#other-owner').getAttribute('href'), '/checkout?owner=other');
    assert.deepEqual(await canonicals(page), [`${origin}/checkout?owner=other`]);
  } finally { await context.close(); }
});

test('cleanup does not remove or overwrite a canonical taken over by another owner', async () => {
  const { context, page } = await openPage();
  try {
    await page.goto(`${origin}/bag`);
    await titleIs(page, 'Bag — Threadrop');
    await page.locator('link[rel="canonical"]').evaluate(link => { link.href = '/checkout?owner=takeover'; });
    await enterCheckout(page);
    assert.deepEqual(await canonicals(page), [`${origin}/checkout?owner=takeover`]);
  } finally { await context.close(); }
});

test('SEO fixtures have no unhandled API requests or unexpected browser diagnostics', () => {
  assert.deepEqual(unexpected, []);
  assert.deepEqual(pageErrors, []);
  const diagnostics = browserDiagnosticsSnapshot();
  for (const key of ['pageErrors', 'unexpectedHttpErrors', 'unexpectedRequestFailures', 'unexpectedConsoleErrors', 'unexpectedMutationAttempts']) {
    assert.deepEqual(diagnostics[key], [], key);
  }
});
