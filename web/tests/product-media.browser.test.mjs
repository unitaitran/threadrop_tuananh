import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { launchChromium, preparePageCapture, browserDiagnosticsSnapshot } from './playwright-browser.mjs';

test.after(() => {
  const diagnostics = browserDiagnosticsSnapshot();
  for (const key of ['pageErrors', 'unexpectedHttpErrors', 'unexpectedRequestFailures', 'unexpectedConsoleErrors', 'unexpectedMutationAttempts']) {
    assert.deepEqual(diagnostics[key], [], `media aggregate ${key} must be clean`);
  }
});

const origin = process.env.STORE_ORIGIN || 'http://localhost:5180';
const output = process.env.MEDIA_EVIDENCE_DIR;
const phase = process.env.MEDIA_PHASE || 'after';
const catalog = JSON.parse(await readFile(new URL('../src/store/catalog.sample.json', import.meta.url), 'utf8'));
const p = catalog.products[0];
const image = p.image;
const variant = { id: 1, blankId: 1, supplierId: 1, color: 'White', colorHex: '#ffffff', size: 'M', ageGroup: 'Adult', sku: 'MEDIA-FIXTURE', price: 29, printable: true };
const images = [1, 2].map(id => ({ id, url: image, alt: p.name, color: 'White' }));
const product = { ...p, id: 1, isPreview: false, isVisible: true, description: p.description || 'Media layout fixture', story: '', tags: [], collectionIds: [], optionsJson: '[]', images, variants: [variant], artworks: [], blanks: [{ id: 1, code: 'TEE', name: 'Classic tee', kind: 'Tee', priceFrom: 29, sizeChart: { rows: [] } }], rating: 0, reviewCount: 0 };
const line = { id: 1, variantId: 1, slug: p.slug, productName: p.name, blank: 'Classic tee', blankName: 'Classic tee', blankKind: 'Tee', productType: 'Tee', color: 'White', colorHex: '#ffffff', size: 'M', ageGroup: 'Adult', sku: 'MEDIA-FIXTURE', unitPrice: 29, qty: 1, lineTotal: 29, available: true, image, designs: [], variantOptions: [], sizeOptions: [], colorOptions: [] };
const quote = { lines: [line], subtotal: 29, discount: 0, shipping: 5, shippingMethod: 'Standard', taxRate: 0, tax: 0, total: 34, shippingOptions: [{ method: 'Standard', fee: 5, arrives: 'Dec 8–12' }], arrives: 'Dec 8–12' };
const order = { id: 1, code: 'MEDIA-FIXTURE', email: 'media@example.test', name: 'Media Fixture', firstName: 'Media', lastName: 'Fixture', address1: '1 Test Street', city: 'Test', state: 'CA', zip: '90210', country: 'US', addressVerified: true, status: 'Pending', statusLabel: 'Pending', channel: 'web', subtotal: 29, shippingFee: 5, tax: 0, discount: 0, total: 34, placedAt: '2026-11-28T00:00:00Z', editableUntil: '2099-11-28T01:00:00Z', editable: true, locked: true, shippingMethod: 'Standard', arrives: 'Dec 8–12', items: 1, allowed: [], lines: [line], exceptions: [], audit: [], emails: [], pendingRequests: [], timeline: [], stepIndex: 0, address: { address1: '1 Test Street', city: 'Test', state: 'CA', zip: '90210' } };
const message = { id: 1, sender: 'Bot', body: 'Media fixture recommendations', createdAt: '2026-11-28T00:00:00Z', products: [{ slug: p.slug, name: p.name, type: 'Tee', image, priceFrom: 29, reason: 'Media layout fixture' }] };

async function fixtures(context) {
  await context.addInitScript(expectedOrigin => {
    // Initial about:blank and cross-origin frames have no fixture storage.
    if (location.origin !== expectedOrigin) return;
    localStorage.setItem('tr_token', 'fixture-only-not-a-real-token');
    localStorage.setItem('tr_server_cart:guest', 'media-fixture');
  }, new URL(origin).origin);
  await context.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    let data;
    if (path === '/api/auth/me') data = { id: 1, name: 'Media fixture', role: 'Admin' };
    else if (path === '/api/catalog') data = catalog;
    else if (path === '/api/admin/products') data = catalog.products.map((v, i) => ({ ...v, id: i + 1, isVisible: true, isPreview: true, printable: 1, variants: 1 }));
    else if (path === '/api/admin/products/1' || path === '/api/products/media-fixture-commerce' || path === `/api/products/${p.slug}`) data = product;
    else if (path === '/api/admin/meta') data = { orders: 1, exceptions: 0, inbox: 1, suppliers: [] };
    else if (path === '/api/admin/orders/1') data = order;
    else if (path === '/api/admin/collections') data = [{ id: 1, name: 'Media fixture collection', slug: 'media-fixture', description: '', story: '', imageUrl: image, productIds: [1, 2], isVisible: true, showOnHome: true }];
    else if (path === '/api/admin/blanks') data = product.blanks;
    else if (path === '/api/admin/suppliers') data = [{ id: 1, code: 'FIXTURE', name: 'Fixture supplier', isActive: true }];
    else if (path === '/api/admin/mappings') data = [{ id: 1, supplierId: 1, supplierName: 'Fixture supplier', productId: 1, productName: p.name, productType: 'Tee', productImage: image, productSku: variant.sku, productPrice: 29, color: 'White', size: 'M', ageGroup: 'Adult', variantMatched: true, supplierVariantId: 'MEDIA', cost: 10, inStock: true }];
    else if (path === '/api/admin/inbox') data = { items: [{ id: 1, customerName: 'Media fixture', status: 'Bot', last: 'Recommendations', lastMessageAt: '2026-11-28T00:00:00Z', unreadForStaff: 0 }], total: 1, offset: 0, limit: 50, hasMore: false, counts: { human: 0, bot: 1, closed: 0, botHandledToday: 1 } };
    else if (path === '/api/admin/inbox/1') data = { id: 1, customerName: 'Media fixture', status: 'Bot', orderVerified: false, ordersCount: 0, messages: [message] };
    else if (path === '/api/settings/public') data = { shopName: 'Threadrop', chatEnabled: true, statusLabels: {}, freeShippingThreshold: 100, editWindowMinutes: 60 };
    else if (path === '/api/cart') data = { version: 1, lines: [{ variantId: 1, qty: 1 }] };
    else if (path === '/api/cart/session') data = { token: 'media-fixture' };
    else if (path === '/api/cart/quote') data = quote;
    else if (path === '/api/track') data = order;
    else if (path === '/api/chat' || path.startsWith('/api/chat/')) data = { token: 'fixture-only-chat', status: 'Bot', orderVerified: false, messages: [message] };
    else if (path === '/api/filters') data = { aesthetics: catalog.aesthetics.map(a => a.name) };
    else data = [];
    await route.fulfill({ json: data });
  });
}

test('aesthetic captions do not cover the garment or print on mobile', async () => {
  const browser = await launchChromium({ liveOrigin: origin });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.goto(origin);
    await page.locator('.tr-aesthetic-tile').first().waitFor();
    const overlap = await page.locator('.tr-aesthetic-tile').evaluateAll(tiles => tiles.map(tile => {
      const photo = tile.querySelector('img').getBoundingClientRect();
      const caption = tile.querySelector('.tr-tile-caption').getBoundingClientRect();
      return photo.bottom > caption.top + 1;
    }));
    assert.deepEqual(overlap, [false, false, false, false, false]);
  } finally { await browser.close(); }
});

test('product grid reserves its geometry while mockup requests are delayed', async () => {
  const browser = await launchChromium();
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
    await fixtures(context);
    await context.route('**/drop01/mockups/**', async route => { await pending; await route.continue(); });
    const page = await context.newPage();
    await page.goto(`${origin}/shop`, { waitUntil: 'domcontentloaded' });
    await page.locator('.tr-product-image').first().waitFor();
    await page.evaluate(async () => {
      await document.fonts.ready;
      // Page entrance transforms are not image-induced layout shifts.
      await Promise.all(document.getAnimations().filter(a => Number.isFinite(a.effect?.getComputedTiming().endTime)).map(a => a.finished));
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
    const measure = () => page.locator('.tr-product-image').evaluateAll(nodes => nodes.slice(0, 12).map(node => {
      const r = node.getBoundingClientRect(); return { width: r.width, height: r.height, top: r.top + scrollY };
    }));
    const before = await measure();
    assert.ok(before.every(r => Math.abs(r.width / r.height - .8) < .01));
    assert.ok(await page.locator('.tr-product-image img').first().evaluate(img => !img.complete), 'baseline must be measured before mockup decode');
    release();
    // Decode the measured frames without the capture helper's full-page scroll,
    // which independently changes sticky header state.
    await page.locator('.tr-product-image img').evaluateAll(async nodes => {
      await Promise.all(nodes.slice(0, 12).map(img => { img.loading = 'eager'; return img.decode(); }));
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
    const after = await measure();
    assert.equal(after.length, before.length);
    for (const [index, box] of after.entries()) for (const key of ['width', 'height', 'top']) {
      assert.ok(Math.abs(box[key] - before[index][key]) < .1, `frame ${index} ${key} must remain stable (subpixel tolerance only)`);
    }
    await context.close();
  } finally { release(); await browser.close(); }
});

test('admin portalled product dialogs retain complete 4:5 mockups', async () => {
  const browser = await launchChromium();
  const results = [];
  if (output) await mkdir(output, { recursive: true });
  try {
    for (const width of [2560, 1280, 390]) {
      const context = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 1100 }, reducedMotion: 'reduce' });
      try {
        await fixtures(context);
        const page = await context.newPage();
        await page.goto(`${origin}/ops/products/1`);
        const capture = async (name, selector) => {
          await page.locator(selector).first().waitFor();
          await preparePageCapture(page);
          const frames = await page.locator(selector).evaluateAll(nodes => nodes.map(node => {
            const img = node.querySelector('img'), rect = node.getBoundingClientRect(), s = getComputedStyle(node), is = getComputedStyle(img), ir = img.getBoundingClientRect();
            return { ratio: rect.width / rect.height, padding: s.padding, fit: is.objectFit, imagePadding: is.padding, imageRatio: ir.width / ir.height, decoded: img.naturalWidth > 0 };
          }));
          results.push({ name, width, frames });
          if (output) await page.screenshot({ path: `${output}/${phase}-${name}-${width}-fixture.png`, fullPage: true, animations: 'disabled' });
        };
        await page.locator('.pe-m:not(.add)').first().click();
        await capture('admin-image-modal', '.ops-dialog button[title="Bấm để xem ảnh phóng to"]');
        await page.getByRole('button', { name: 'Đóng', exact: true }).click();
        await page.getByTitle('Gắn ảnh cho White', { exact: true }).click();
        await capture('admin-image-picker', '.ops-dialog .pe-pick-item:has(img)');
        await page.getByRole('button', { name: 'Đóng', exact: true }).click();
        await page.goto(`${origin}/ops/storefront?tab=collections`);
        await capture('admin-collections', 'td div:has(> img[src*="/drop01/mockups/"])');
        await page.getByRole('button', { name: 'Sửa', exact: true }).first().click();
        await capture('admin-collection-modal', '.ops-dialog .ph:has(> img[src*="/drop01/mockups/"])');
      } finally { await context.close(); }
    }
    if (phase !== 'before') for (const result of results) for (const frame of result.frames) {
      assert.ok(Math.abs(frame.ratio - .8) < .01, JSON.stringify(result));
      assert.ok(Math.abs(frame.imageRatio - .8) < .01, JSON.stringify(result));
      assert.equal(frame.padding, '0px', JSON.stringify(result));
      assert.equal(frame.imagePadding, '0px', JSON.stringify(result));
      assert.equal(frame.fit, 'contain', JSON.stringify(result));
      assert.equal(frame.decoded, true, JSON.stringify(result));
    }
  } finally {
    await browser.close();
    if (output) await writeFile(`${output}/${phase}-portal-checks.json`, JSON.stringify(results, null, 2));
  }
});

test('admin collection mockup cover also retains the full portrait photo', async () => {
  const browser = await launchChromium();
  try {
    for (const width of [2560, 1280, 390]) {
      const context = await browser.newContext({ viewport: { width, height: 900 } });
      await fixtures(context);
      const page = await context.newPage();
      await page.goto(`${origin}/ops/storefront?tab=collections`);
      const cover = page.locator('td img').first();
      await cover.waitFor();
      const geometry = await cover.evaluate(img => {
        const r = img.getBoundingClientRect(); return { ratio: r.width / r.height, fit: getComputedStyle(img).objectFit };
      });
      if (output) await page.screenshot({ path: `${output}/after-admin-collections-${width}-fixture.png`, fullPage: true });
      assert.ok(Math.abs(geometry.ratio - .8) < .01, JSON.stringify(geometry));
      assert.equal(geometry.fit, 'contain');
      await context.close();
    }
  } finally { await browser.close(); }
});

const cases = [
  { name: 'home', route: '/', selector: '.tr-product-image, .tr-aesthetic-tile > img, .tr-editorial-art', live: true },
  { name: 'shop', route: '/shop', selector: '.tr-product-image', live: true },
  { name: 'search', route: '/shop?q=rootbound', selector: '.tr-product-image', live: true },
  { name: 'preview-related', route: `/p/${p.slug}`, selector: '.store-product-preview-stage, .tr-product-image', live: true },
  { name: 'commerce-gallery', route: '/p/media-fixture-commerce', selector: '.store-product-stage > .product-image, .store-product-thumb' },
  { name: 'bag', route: '/bag', selector: '.store-bag-line .product-image' },
  { name: 'checkout', route: '/checkout', selector: '.store-checkout .product-image' },
  { name: 'track', route: '/track?code=MEDIA-FIXTURE&email=media@example.test', selector: '.trk .product-image' },
  { name: 'admin-products', route: '/ops/products', selector: 'tbody .product-image' },
  { name: 'admin-product', route: '/ops/products/1', selector: '.pe-m:not(.add)' },
  { name: 'admin-order', route: '/ops/orders/1', selector: '.li-thumb .product-image' },
  { name: 'admin-suppliers', route: '/ops/suppliers', selector: '.product-image' },
  { name: 'admin-inbox', route: '/ops/inbox?filter=bot&id=1', selector: '.inbox-prod img' },
  { name: 'chat', route: `/p/${p.slug}`, selector: '.discovery-card img', chat: true },
];

test('product mockups reserve uncropped 4:5 frames across storefront and ops', { timeout: 600000 }, async () => {
  const report = { phase, cases: [], ownedPids: [], pageErrors: [], notes: 'Live storefront GETs; other cases use explicit synthetic API fixtures, not authenticated ops acceptance.' };
  if (output) await mkdir(output, { recursive: true });
  const browser = await launchChromium();
  const cdp = await browser.newBrowserCDPSession();
  report.ownedPids = (await cdp.send('SystemInfo.getProcessInfo')).processInfo.map(v => v.id);
  await cdp.detach();
  try {
    for (const width of [2560, 1280, 390]) {
      for (const item of cases) {
        const context = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 1100 }, reducedMotion: 'reduce' });
        try {
          if (!item.live) await fixtures(context);
          else await context.route('**/api/**', route => {
            const req = route.request();
            if (['GET', 'HEAD'].includes(req.method()) || new URL(req.url()).pathname === '/api/cart/session') return route.continue();
            return route.abort('blockedbyclient');
          });
          const page = await context.newPage();
          page.setDefaultTimeout(20000);
          page.on('pageerror', error => report.pageErrors.push({ name: item.name, message: error.message }));
          await page.goto(`${origin}${item.route}`);
          if (item.chat) { await page.waitForTimeout(800); await page.getByRole('button', { name: 'Open chat', exact: true }).click(); }
          await page.locator(item.selector).first().waitFor().catch(async error => { console.log(item.name, page.url(), await page.locator('body').innerText()); throw error; });
          assert.equal(new URL(page.url()).pathname, item.route.split('?')[0], 'capture must not be auth redirect');
          await preparePageCapture(page);
          if (item.chat) await page.locator(item.selector).first().scrollIntoViewIfNeeded();
          const geometry = await page.locator(item.selector).evaluateAll(nodes => nodes.map(node => {
            const box = node.getBoundingClientRect(), style = getComputedStyle(node);
            return { width: box.width, height: box.height, ratio: box.width / box.height, padding: style.padding, fit: style.objectFit, image: node.tagName === 'IMG' ? node.naturalWidth : node.querySelector('img')?.naturalWidth };
          }));
          const name = `${phase}-${item.name}-${width}-${item.live ? 'live' : 'fixture'}`;
          if (output) {
            await page.screenshot({ path: `${output}/${name}.png`, fullPage: !item.chat, animations: 'disabled' });
            if (item.name === 'home') {
              for (const [label, selector] of [['aesthetics', '.tr-aesthetic-tile'], ['arrivals', '.tr-product-image'], ['editorial', '.tr-editorial-art']]) {
                await page.locator(selector).first().scrollIntoViewIfNeeded();
                await page.screenshot({ path: `${output}/${name}-${label}.png`, animations: 'disabled' });
              }
            }
          }
          report.cases.push({ name: item.name, width, url: page.url(), source: item.live ? 'live' : 'synthetic fixture', geometry });
          if (phase !== 'before') for (const box of geometry) assert.ok(Math.abs(box.ratio - .8) < .02, `${item.name} ${width}: expected 4:5, received ${box.ratio}`);
        } finally { await context.close(); }
      }
    }
    assert.deepEqual(report.pageErrors, []);
  } finally {
    await browser.close();
    report.browserClosed = true;
    if (output) await writeFile(`${output}/${phase}-checks.json`, JSON.stringify(report, null, 2));
  }
});
