import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { launchChromium, expectFixtureResponse } from './playwright-browser.mjs';
let server, browser, origin;
before(async () => {
  server = await createServer({ root: fileURLToPath(new URL('../', import.meta.url)), server: { host: '127.0.0.1', port: 0, proxy: {} } });
  await server.listen(); origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  browser = await launchChromium();
});
after(async () => { try { await browser?.close(); } finally { await server?.close(); } });
async function open(saved, stale = false) {
  const context = await browser.newContext();
  await context.addInitScript(saved => { try { if (saved) localStorage.setItem('tr_server_cart:guest', saved); } catch {} }, saved);
  const page = await context.newPage(), calls = [];
  await page.route('**/api/**', async route => {
    const request = route.request(), path = new URL(request.url()).pathname;
    calls.push(`${request.method()} ${path}`);
    if (path === '/api/cart/session') { await new Promise(resolve => setTimeout(resolve, 60)); return route.fulfill({ json: { token: 'new-fixture-session' } }); }
    if (path === '/api/cart') {
      if (stale && request.headers()['x-cart-token'] === saved) { expectFixtureResponse(request, 404); return route.fulfill({ status: 404, json: { title: 'Cart not found' } }); }
      return route.fulfill({ json: { version: 0, lines: [] } });
    }
    if (path === '/api/cart/prepare') return route.fulfill({ json: { nonce: 'fixture-nonce' } });
    if (path === '/api/cart/confirm') return route.fulfill({ json: { cart: { version: 1, lines: [{ variantId: 11, qty: 1 }] } } });
    if (path === '/api/cart/restore') return route.fulfill({ json: { version: 1, lines: [{ variantId: 11, qty: 1 }] } });
    if (path === '/api/events') return route.fulfill({ status: 204 });
    throw new Error(`Unexpected cart fixture: ${request.method()} ${path}`);
  });
  await page.goto(`${origin}/tests/fixtures/cart.html`);
  await page.waitForFunction(() => window.cartTest && !window.cartTest.loading);
  return { context, page, calls };
}
test('fresh StrictMode mount, refresh, clear and empty restore create no session', async () => {
  const { context, page, calls } = await open(null);
  try {
    await page.evaluate(async () => { await window.cartTest.refresh(); await window.cartTest.clear(); await window.cartTest.restoreLegacy(); window.dispatchEvent(new Event('focus')); });
    await page.waitForTimeout(100);
    assert.deepEqual(calls, []);
    assert.equal(await page.evaluate(() => window.cartTest.error), null);
  } finally { await context.close(); }
});
test('simultaneous first adds share one session and later adds reuse it', async () => {
  const { context, page, calls } = await open(null);
  try {
    assert.deepEqual(await page.evaluate(() => Promise.all([window.cartTest.add(11), window.cartTest.add(12)])), [true, true]);
    assert.equal(calls.filter(c => c === 'POST /api/cart/session').length, 1);
    assert.equal(calls.filter(c => c === 'POST /api/cart/prepare').length, 2);
    assert.equal(await page.evaluate(() => localStorage.getItem('tr_server_cart:guest')), 'new-fixture-session');
    await page.evaluate(() => window.cartTest.add(13));
    assert.equal(calls.filter(c => c === 'POST /api/cart/session').length, 1);
  } finally { await context.close(); }
});
test('existing session restores its cart without creating another', async () => {
  const { context, page, calls } = await open('saved-fixture');
  try { assert.ok(calls.includes('GET /api/cart')); assert.equal(calls.filter(c => c.startsWith('POST')).length, 0); await page.evaluate(() => window.cartTest.add(11)); assert.equal(calls.includes('POST /api/cart/session'), false); }
  finally { await context.close(); }
});
test('expired saved session stays empty until an explicit add', async () => {
  const { context, page, calls } = await open('stale-fixture', true);
  try {
    assert.equal(calls.includes('POST /api/cart/session'), false);
    await page.evaluate(() => window.cartTest.refresh());
    assert.equal(calls.includes('POST /api/cart/session'), false);
    assert.equal(await page.evaluate(() => window.cartTest.add(11)), true);
    assert.equal(calls.filter(c => c === 'POST /api/cart/session').length, 1);
  } finally { await context.close(); }
});
