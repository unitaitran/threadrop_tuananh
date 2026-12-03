import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { launchChromium, expectRequestFailure } from './playwright-browser.mjs';

const origin = process.env.STORE_ORIGIN || 'http://localhost:5180';
const evidence = process.env.LOB_EVIDENCE_DIR;
const phase = process.env.LOB_PHASE || 'after';
const exception = {
  id: 99001, orderId: 99001, orderCode: 'QA-EX', code: 'OutOfStock', status: 'Open',
  dueAt: '2030-12-01T00:00:00Z', createdAt: '2026-11-01T00:00:00Z',
  detail: 'Sản phẩm hiện không còn màu đã chọn. Cần kiểm tra phương án thay thế phù hợp trước khi tiếp tục xử lý.',
  source: 'System', summary: 'Kiểm tra tồn kho cho sản phẩm',
};
const exceptionDetail = {
  ...exception, agentStatus: 'Idle',
  order: { id: 99001, code: 'QA-EX', name: 'Layout fixture', email: 'qa@example.test', status: 'NeedsAction', total: 54, editableUntil: '2030-12-01T00:00:00Z', address: 'Fixture address', address1: 'Fixture address', city: 'Test', state: 'CA', zip: '00000' },
  line: { id: 99001, productName: 'Fixture graphic hoodie', sku: 'QA-ONLY', blankName: 'Hoodie', color: 'Black', size: 'M', qty: 1 },
  proposals: [], history: [], sameGroup: 0,
};
let browser;
const cleanup = { ownedPids: [process.pid], browserClosed: false };
before(async () => {
  browser = await launchChromium();
  const session = await browser.newBrowserCDPSession();
  cleanup.ownedPids.push(...(await session.send('SystemInfo.getProcessInfo')).processInfo.map(p => p.id));
  await session.detach();
  if (evidence) await mkdir(evidence, { recursive: true });
});
after(async () => {
  await browser?.close();
  cleanup.browserClosed = true;
  if (evidence) await writeFile(`${evidence}/regression-cleanup.json`, JSON.stringify(cleanup, null, 2));
});

async function capture(page, name) {
  if (evidence) await page.screenshot({ path: `${evidence}/${name}.png` });
}
async function visibleAncestors(locator) {
  return locator.evaluate(node => {
    for (; node; node = node.parentElement) if (Number(getComputedStyle(node).opacity) < .99) return false;
    return true;
  });
}

test('decorative Reveal fails open when its observer never delivers, including StrictMode remount', async () => {
  const context = await browser.newContext();
  try {
    await context.addInitScript(() => { window.IntersectionObserver = class { observe() {} disconnect() {} }; });
    const page = await context.newPage();
    await page.goto(`${origin}/bag`);
    await page.evaluate(async () => {
      const { createElement, StrictMode } = (await import('/node_modules/.vite/deps/react.js')).default;
      const { createRoot } = (await import('/node_modules/.vite/deps/react-dom_client.js')).default;
      const { Reveal } = await import('/src/store/experience.tsx');
      const host = document.createElement('div');
      host.id = 'qa-reveal';
      document.body.append(host);
      const root = createRoot(host);
      root.render(createElement(StrictMode, null, createElement(Reveal, null, 'Visible without observer')));
    });
    await page.locator('#qa-reveal .store-reveal-pending').waitFor({ state: 'attached' });
    await page.waitForTimeout(1300);
    assert.equal(await page.locator('#qa-reveal .store-reveal-pending').count(), 0);
    assert.equal(await visibleAncestors(page.locator('#qa-reveal')), true);
  } finally { await context.close(); }
});

for (const width of [1440, 390]) {
  test(`Ops exception list and detail fit the document (${width}, fixture only)`, async () => {
    const context = await browser.newContext({ viewport: { width, height: 844 } });
    try {
      await context.addInitScript(fixtureOrigin => { if (location.origin !== fixtureOrigin) return; try { localStorage.setItem('tr_token', 'fixture-only-not-a-real-token'); } catch { /* opaque document */ } }, origin);
      const page = await context.newPage();
      await page.route('**/api/**', route => {
        const path = new URL(route.request().url()).pathname;
        assert.equal(route.request().method(), 'GET', 'Ops layout test must not write');
        const json = path === '/api/auth/me' ? { id: 99001, name: 'Layout fixture', role: 'Admin' }
          : path === '/api/admin/meta' ? { orders: 0, exceptions: 1, inbox: 0, suppliers: [] }
          : path === '/api/admin/exceptions' ? [exception]
          : path === '/api/admin/exceptions/99001' ? exceptionDetail : [];
        return route.fulfill({ json });
      });
      await page.goto(`${origin}/ops/exceptions?id=99001`);
      await page.locator('.ex-it').first().click();
      await page.locator('.ex-tabs').waitFor();
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(400);
      await capture(page, `${phase}-exceptions-fixture-${width}`);
      for (const expanded of [false, true]) {
        if (expanded) await page.locator('.side').hover();
        else await page.mouse.move(width - 1, 1);
        await page.waitForTimeout(300);
        const metrics = await page.evaluate(() => ({ width: innerWidth, scrollWidth: document.documentElement.scrollWidth }));
        console.log('Ops fixture metrics:', width, expanded ? 'expanded' : 'collapsed', metrics);
        await capture(page, `${phase}-exceptions-fixture-${expanded ? 'expanded' : 'collapsed'}-${width}`);
        assert.equal(metrics.scrollWidth, width);
        if (expanded && width === 390) {
          const local = await page.locator('.ex-shell').evaluate(node => {
            node.scrollLeft = node.scrollWidth;
            return { scrollLeft: node.scrollLeft, documentScroll: scrollX };
          });
          assert.ok(local.scrollLeft > 0, 'narrow expanded pane scrolls locally');
          assert.equal(local.documentScroll, 0);
        }
      }
      await page.mouse.move(width - 1, 1);
      await page.waitForTimeout(300);
      await page.locator('.ex-shell').evaluate(node => { node.scrollLeft = 0; });
      const tabs = page.locator('.ex-tabs');
      const bounds = await tabs.boundingBox();
      assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= width);
      if (width === 390) {
        const list = await page.locator('.ex-left-col').boundingBox();
        const detail = await page.locator('.ex-card').boundingBox();
        assert.ok(detail.y >= list.y + list.height - 1, 'detail stacks below list');
      }
    } finally { await context.close(); }
  });
}

for (const width of [1440, 390]) {
  test(`empty routes fail open if reveal observer never fires (${width})`, async () => {
    const context = await browser.newContext({ viewport: { width, height: 1000 } });
    try {
      // Delayed/missed observer notifications must never strand essential content.
      await context.addInitScript(() => {
        window.IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} };
      });
      const page = await context.newPage();
      for (const path of ['/bag', '/checkout']) {
        await page.goto(`${origin}${path}`);
        const empty = page.locator('.store-bag-empty');
        await empty.waitFor({ state: 'attached' });
        assert.equal(await empty.evaluate(node => Boolean(node.closest('.store-reveal-pending'))), false);
        await empty.evaluate(async node => {
          const animations = [];
          for (; node; node = node.parentElement) animations.push(...node.getAnimations());
          await Promise.all(animations.map(animation => animation.finished));
        });
        assert.equal(await visibleAncestors(empty), true, `${path} essential content is immediately readable`);
        await page.waitForTimeout(5000);
        assert.equal(await visibleAncestors(empty), true, `${path} text and CTA must be visible after 5s`);
        await capture(page, `observer-fallback-${path.slice(1)}-${width}`);
      }
    } finally { await context.close(); }
  });
}

for (const width of [1440, 390]) {
  test(`size guide uses a consistent dark header and accessible close target (${width})`, async () => {
    const context = await browser.newContext({ viewport: { width, height: 844 } });
    try {
      const page = await context.newPage();
      await page.goto(`${origin}/p/rootbound-lantern`);
      await page.getByRole('button', { name: 'Size guide', exact: true }).click();
      const dialog = page.getByRole('dialog', { name: 'Size guide', exact: true });
      await dialog.evaluate(async node => { await Promise.all(node.getAnimations().map(animation => animation.finished)); });
      const colors = await dialog.evaluate(node => ({
        body: getComputedStyle(node).backgroundColor,
        head: getComputedStyle(node.querySelector('.shared-dialog-head')).backgroundColor,
      }));
      assert.equal(colors.head, colors.body);
      const box = await dialog.getByRole('button', { name: 'Close', exact: true }).boundingBox();
      assert.ok(box.width >= 44 && box.height >= 44);
      await capture(page, `size-guide-${width}`);
      await page.keyboard.press('Escape');
      assert.equal(await dialog.count(), 0);
    } finally { await context.close(); }
  });

  test(`Shop and Home card images have meaningful error fallback (${width})`, async () => {
    const context = await browser.newContext({ viewport: { width, height: 844 } });
    try {
      const page = await context.newPage();
      // Fault injection only: never claim these screenshots represent live broken assets.
      await page.route('**/drop01/mockups/**', route => { expectRequestFailure(route.request()); return route.abort(); });
      for (const path of ['/shop', '/']) {
        await page.goto(`${origin}${path}`);
        const card = page.locator('.tr-product-image').first();
        await card.scrollIntoViewIfNeeded();
        await page.waitForTimeout(400);
        const fallback = card.getByRole('img', { name: /preview unavailable/i });
        assert.equal(await fallback.count(), 1);
        assert.match(await fallback.innerText(), /Preview unavailable/);
        await capture(page, `image-error-${path === '/' ? 'home' : 'shop'}-${width}`);
      }
    } finally { await context.close(); }
  });
}
