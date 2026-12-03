/** Layout/Login regression. API fixtures only; no live credentials or DB writes.
 * STORE_ORIGIN=http://localhost:5299 PLAYWRIGHT_CHANNEL=msedge node scripts/ops-shell-check.mjs
 */
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { launchChromium, expectFixtureResponse } from '../tests/playwright-browser.mjs';

const origin = process.env.STORE_ORIGIN || 'http://localhost:5299';
const shots = process.env.OPS_SHOTS || '../_shots/ops-shell';
const browser = await launchChromium();
try {
  {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  try {
    const page = await context.newPage();
    await page.goto(`${origin}/threadropadmin`);
    await page.locator('#ops-email').waitFor();
    await page.waitForLoadState('networkidle');
    await mkdir(shots, { recursive: true });
    await page.screenshot({ path: `${shots}/login-1280.png` });
    assert.equal(await page.locator('.ops-input > #ops-email').count(), 1, 'Email uses shared Input');
    assert.equal(await page.locator('.ops-input > #ops-password').count(), 1, 'Password uses shared Input');
    assert.equal(await page.locator('button.ops-btn[type="submit"][data-variant="primary"]').count(), 1, 'Login uses shared primary Button');
    assert.equal(await page.getByRole('heading', { level: 1, name: 'Threadrop Admin' }).count(), 1);
    console.log('PASS Login uses shared Input/Button and a semantic heading');
  } finally { await context.close(); }
  }
  {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  try {
    await context.addInitScript(o => { if (location.origin === o) localStorage.setItem('tr_token', 'isolated-shell-fixture'); }, new URL(origin).origin);
    await context.route('**/api/**', route => {
      const path = new URL(route.request().url()).pathname;
      if (path === '/api/auth/me') return route.fulfill({ json: { id: 1, name: 'Nhân viên kiểm thử', role: 'Admin' } });
      if (path === '/api/admin/meta') return route.fulfill({ json: { orders: 45, exceptions: 2, inbox: 3, suppliers: [] } });
      if (path === '/api/admin/orders') return route.fulfill({ json: { items: [], total: 0, page: 1, pageSize: 20, counts: {}, approvable: 0, updatedAt: '2026-11-30T12:00:00Z' } });
      expectFixtureResponse(route.request(), 404);
      return route.fulfill({ status: 404, json: { title: 'Fixture empty' } });
    });
    const page = await context.newPage();
    await page.goto(`${origin}/ops/orders`);
    await page.locator('.ops-app .who-name').waitFor();
    await page.waitForLoadState('networkidle');
    assert.equal(await page.locator('.who-actions .ops-btn').count(), 1, 'Logout uses shared Button');
    assert.equal(await page.getByRole('group', { name: 'Vận hành', exact: true }).count(), 1, 'Navigation groups are named');
    assert.equal(await page.locator('.side-nav .ops-badge').count(), 3, 'Sidebar counts use shared Badge');
    console.log('PASS Shell uses shared Button/Badge and named navigation groups');
  } finally { await context.close(); }
  }
} finally { await browser.close(); }
