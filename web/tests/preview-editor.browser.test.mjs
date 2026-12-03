import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { launchChromium } from './playwright-browser.mjs';
const origin = process.env.STORE_ORIGIN || 'http://localhost:5180';
test('all 35 Preview links open the admin editor, never the storefront', async () => {
  const catalog = JSON.parse(await readFile(new URL('../public/drop01/catalog.json', import.meta.url), 'utf8'));
  const rows = catalog.products.map((p,i) => ({ ...p, id:i+1, isVisible:false, variants:20, printable:20, aesthetic:p.aestheticName }));
  const browser = await launchChromium();
  try {
    const context = await browser.newContext();
    await context.addInitScript(() => { if(location.protocol.startsWith('http')) localStorage.setItem('tr_token','fixture-only'); });
    const page = await context.newPage();
    page.on('pageerror', e => console.log('QA page error',e.message));
    page.on('console', m => { if(m.type()==='error') console.log('QA console',m.text()); });
    await page.route('**/api/**', route => {
      const path = new URL(route.request().url()).pathname;
      return route.fulfill({ json: path === '/api/auth/me' ? {id:1,name:'Preview QA',role:'Admin'} : path === '/api/admin/products' ? rows : path === '/api/admin/meta' ? {orders:0,exceptions:0,inbox:0,suppliers:[]} : [] });
    });
    await page.goto(`${origin}/ops/products`);
    await page.getByRole('table',{name:'Danh sách sản phẩm',exact:true}).waitFor().catch(async e => { console.log('QA state', page.url(), await page.locator('body').innerText()); throw e; });
    const links = await page.locator('tbody tr td:first-child a').evaluateAll(els => els.map(e => e.getAttribute('href')));
    assert.deepEqual(links, rows.map(p => `/ops/products/${p.id}`));
    await context.close();
  } finally { await browser.close(); }
});
