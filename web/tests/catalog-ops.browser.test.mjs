import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdir } from 'node:fs/promises';
import { launchChromium } from './playwright-browser.mjs';
const origin = process.env.STORE_ORIGIN || 'http://localhost:5180';
const evidence = process.env.DROP_EVIDENCE_DIR;
const snapshot = process.env.OPS_SNAPSHOT;

test('ops preview list separates archived commerce and cannot enable sales (real DB snapshot replay, not authenticated)', { skip: !snapshot }, async () => {
  const rows = JSON.parse(await readFile(snapshot, 'utf8'));
  assert.equal(rows.filter(p => p.isPreview).length, 35);
  const browser = await launchChromium();
  try {
    for (const width of [2560, 1440, 1280, 390]) {
      const context = await browser.newContext({ viewport: { width, height: 1000 } });
      const page = await context.newPage();
      await context.addInitScript(() => localStorage.setItem('tr_token', 'fixture-only-not-a-real-token'));
      await page.route('**/api/**', async route => {
        const url = new URL(route.request().url());
        if (url.pathname === '/api/admin/sales-rag/sync') {
          assert.equal(route.request().method(), 'POST');
          return route.fulfill({ status: 503, json: { title: 'Trợ lý bán hàng chưa sẵn sàng', detail: 'Không thể kết nối dịch vụ trợ lý. Dữ liệu sản phẩm vẫn được giữ nguyên; vui lòng thử lại sau.' } });
        }
        const data = url.pathname === '/api/auth/me' ? { id: 1, name: 'QA snapshot replay', role: 'Admin' }
          : url.pathname === '/api/admin/products' ? rows
          : url.pathname === '/api/admin/meta' ? { orders: 4, exceptions: 1, inbox: 1, suppliers: [] } : [];
        await route.fulfill({ json: data });
      });
      await page.goto(`${origin}/ops/products`);
      await page.getByRole('table', { name: 'Danh sách sản phẩm', exact: true }).waitFor();
      await page.getByLabel('Số dòng mỗi trang').selectOption('50');
      await page.waitForFunction(() => document.querySelectorAll('tbody tr').length === 35);
      assert.equal(await page.locator('tbody tr').count(), 35);
      assert.equal(await page.getByText('Chọn gu', { exact: true }).count(), 0);
      assert.equal(await page.getByRole('button', { name: /^Hiện sản phẩm/ }).count(), 0);
      assert.equal(await page.locator('.ops-toast.warn').count(), 0);
      assert.match(await page.locator('tbody').innerText(), /Midnight Root Archive/);
      assert.match(await page.locator('tbody').innerText(), /29/);
      assert.match(await page.locator('tbody').innerText(), /Preview/);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
      await page.evaluate(async () => { await document.fonts.ready; await Promise.all([...document.images].map(i => { i.loading = 'eager'; return i.decode().catch(()=>{}); })); });
      if (evidence) { await mkdir(evidence,{ recursive:true }); await page.screenshot({ path: `${evidence}/ops-${width}-snapshot-replay.png`, fullPage: true }); }
      await page.getByRole('button', { name: 'Cập nhật trợ lý bán hàng', exact: true }).click();
      await page.locator('.ops-toast.warn').waitFor();
      assert.match(await page.locator('.ops-toast.warn').innerText(), /Dữ liệu sản phẩm vẫn được giữ nguyên/);
      assert.doesNotMatch(await page.locator('.ops-toast.warn').innerText(), /Unexpected error/);
      await page.getByLabel('Số dòng mỗi trang').selectOption('50');
      await page.waitForFunction(() => document.querySelectorAll('tbody tr').length === 35);
      assert.equal(await page.locator('tbody tr').count(), 35);
      await context.close();
    }
  } finally { await browser.close(); }
});
