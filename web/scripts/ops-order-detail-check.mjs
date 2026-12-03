// Isolated browser regression: fixture API only; never mutates the live DB.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { launchChromium, expectFixtureResponse, assertBrowserDiagnostics, injectBrowserDiagnosticSentinel } from '../tests/playwright-browser.mjs';
const origin = process.env.STORE_ORIGIN || 'http://localhost:5299';
const shots = process.env.OPS_SHOTS;
const longName = 'Áo thun Threadrop với tên sản phẩm rất dài để kiểm tra xuống dòng tự nhiên và không mất thông tin khi xem chi tiết đơn hàng';
const order = {
  id: 9001, code: 'QA-9001', email: 'fixture@example.test', firstName: 'Khách', lastName: 'kiểm thử',
  address1: '123 Test Street', city: 'Portland', state: 'OR', zip: '97201', country: 'US', addressVerified: true,
  shippingMethod: 'Standard', subtotal: 50, discount: 0, shippingFee: 5, tax: 0, total: 55,
  status: 'Pending', supplierId: 1, supplier: 'Xưởng kiểm thử', channel: 'web', note: 'Ghi chú kiểm thử',
  placedAt: '2026-11-29T12:00:00Z', editableUntil: '2027-01-01T12:00:00Z', editable: true, locked: false,
  allowed: ['Shipped', 'Cancelled'], exceptions: [{ id: 42, code: 'AddressInvalid', status: 'Open', detail: 'Địa chỉ cần kiểm tra (fixture)', source: 'AutoCheck', createdAt: '2026-11-29T12:00:00Z', dueAt: '2027-01-01T12:00:00Z', proposals: 0 }], audit: [], emails: [],
  lines: [{ id: 1, productName: longName, sku: 'QA-SKU', blankName: 'Cotton', color: 'Đen', size: 'XL', qty: 2, unitPrice: 25, variantId: 1,
    image: '/favicon.svg', variantOptions: [{ id: 1, label: 'Đen / XL', price: 25 }], designs: [{ id: 1, placement: 'Front', fileUrl: '/favicon.svg', fileName: 'fixture.svg', contentType: 'image/svg+xml', source: 'Staff', dpi: 300 }] }],
};
let fail = false;
let delay = 700;
let role = 'Admin';
let mutationFails = false;
const mutations = [];
const browser = await launchChromium();
try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 1000 } });
  await context.addInitScript(o => {
    if (location.origin === o) localStorage.setItem('tr_token', 'isolated-ui-fixture');
  }, new URL(origin).origin);
  await context.route('**/api/**', async route => {
    const req = route.request(); const path = new URL(req.url()).pathname;
    if (path === '/api/auth/me') return route.fulfill({ json: { id: 1, name: 'QA', role } });
    if (path === '/api/admin/exceptions') return route.fulfill({ json: [] });
    if (path === '/api/admin/meta') return route.fulfill({ json: { orders: 1, exceptions: 0, inbox: 0, suppliers: [{ id: 1, name: 'Xưởng kiểm thử' }] } });
    if (req.method() !== 'GET') {
      mutations.push({ path, method: req.method(), body: req.headers()['content-type']?.includes('application/json') ? req.postDataJSON() : null });
      if (req.method() === 'PATCH' && path === '/api/admin/orders/9001' && !mutationFails) order.exceptions = [];
      if (mutationFails) expectFixtureResponse(req, 400);
      return route.fulfill(mutationFails ? { status: 400, json: { title: 'Thao tác kiểm thử thất bại' } } : { json: { status: 'Succeeded', amountCents: 500 } });
    }
    if (path === '/api/admin/orders/9001') {
      await new Promise(r => setTimeout(r, delay));
      if (fail) expectFixtureResponse(req, 500);
      return route.fulfill(fail ? { status: 500, json: { title: 'Lỗi kiểm thử' } } : { json: order });
    }
    return route.fulfill({ json: {} });
  });
  const page = await context.newPage();
  await injectBrowserDiagnosticSentinel(page);
  const detailResponse = response => response.request().method() === 'GET' && new URL(response.url()).pathname === '/api/admin/orders/9001';
  // Dialogs close before invalidation GETs finish. networkidle may describe an
  // earlier load: await the exact new response/body before the next operation.
  async function mutateAndRefresh(action) {
    const pending = page.waitForResponse(detailResponse);
    await action();
    const response = await pending;
    assert.equal(response.status(), 200);
    assert.equal(await response.finished(), null, 'invalidation GET body finished');
  }
  async function reloadDetail() {
    await page.waitForLoadState('networkidle');
    const pending = page.waitForResponse(detailResponse);
    await page.reload();
    assert.equal(await (await pending).finished(), null, 'reload detail GET body finished');
  }
  await page.goto(`${origin}/ops/orders/9001?status=Pending&page=3`);
  await page.locator('.ops-skeleton[role="status"]').waitFor({ timeout: 5000 });
  console.log('PASS loading uses Skeleton');
  await page.getByRole('heading', { name: 'QA-9001' }).waitFor();
  assert.equal(await page.getByRole('link', { name: '← Đơn hàng', exact: true }).getAttribute('href'), '/ops/orders?status=Pending&page=3');
  console.log('PASS return link preserves filters/page');
  assert.equal(await page.locator('.od-page .ops-badge').first().innerText(), 'Chờ gửi xưởng');
  for (const width of [1280, 2560, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    const overflow = await page.evaluate(() => ({ width: innerWidth, scroll: document.documentElement.scrollWidth, elements: [...document.querySelectorAll('.od-container *')].filter(e => e.getBoundingClientRect().right > innerWidth + 1).slice(0, 12).map(e => ({ tag: e.tagName, cls: e.className, right: e.getBoundingClientRect().right, width: e.getBoundingClientRect().width })) }));
    assert(overflow.scroll <= width, `No horizontal overflow ${width}: ${JSON.stringify(overflow)}`);
    const title = page.locator('.li-title');
    assert.equal(await title.innerText(), longName);
    assert(await title.evaluate(e => e.scrollHeight <= e.clientHeight + 1), `No clipped title ${width}`);
    const boxes = await page.locator('.li-thumb, .li-row > .slot, .li-info').evaluateAll(es => es.map(e => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; }));
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i], b = boxes[j];
      assert(!(a.x < b.x + b.w - 1 && b.x < a.x + a.w - 1 && a.y < b.y + b.h - 1 && b.y < a.y + a.h - 1), `Line elements do not overlap ${width}`);
    }
    if (shots) { await mkdir(shots, { recursive: true }); await page.screenshot({ path: `${shots}/detail-${width}.png`, fullPage: true }); }
    console.log(`PASS responsive ${width}, long name and line alignment`);
  }
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.getByRole('button', { name: 'Sửa đơn', exact: true }).click();
  const dialog = page.getByRole('dialog'); await dialog.waitFor();
  assert(await page.locator('.ops-modal-bg').evaluate(e => { const r = e.getBoundingClientRect(); return r.x === 0 && r.y === 0 && r.width === innerWidth && r.height === innerHeight; }));
  if (shots) await page.screenshot({ path: `${shots}/edit-1280.png`, animations: 'disabled' });
  await page.keyboard.press('Escape'); await dialog.waitFor({ state: 'hidden' });
  await page.locator('button[title="Xem mockup"]').click();
  await dialog.waitFor(); assert(await dialog.locator('img').count());
  await page.getByRole('button', { name: 'Phóng to', exact: true }).click();
  assert.match(await dialog.locator('img').getAttribute('style'), /1.25/);
  await page.keyboard.press('Escape'); await dialog.waitFor({ state: 'hidden' });
  await page.getByRole('button', { name: 'Kiểm tra lại đơn tự động', exact: true }).click();
  await mutateAndRefresh(() => dialog.getByRole('button', { name: 'Kiểm tra', exact: true }).click());
  await page.locator('.ops-toast').waitFor();
  assert.equal(mutations.length, 1); assert.equal(mutations[0].path, '/api/admin/orders/9001/recheck');
  console.log('PASS modal portal, image controls, recheck and toast');
  delay = 0;
  await page.evaluate(() => history.replaceState({ ...history.state, usr: { from: '/ops/orders?status=Shipped&page=7&q=QA' } }, ''));
  await reloadDetail();
  await page.getByRole('heading', { name: 'QA-9001' }).waitFor();
  assert.equal(await page.getByRole('link', { name: '← Đơn hàng', exact: true }).getAttribute('href'), '/ops/orders?status=Shipped&page=7&q=QA');
  const tablist = page.getByRole('tablist', { name: 'Chi tiết kiểm soát đơn hàng' });
  await tablist.getByRole('tab', { name: 'Đơn cùng vấn đề', exact: false }).click();
  await page.getByRole('button', { name: 'Sửa đơn', exact: true }).click();
  await dialog.waitFor();
  await dialog.getByLabel('Địa chỉ', { exact: true }).fill('456 Verified Street');
  await dialog.locator('textarea').fill('Ghi chú đã cập nhật');
  await dialog.getByRole('button', { name: 'Tiếp tục', exact: true }).click();
  await mutateAndRefresh(() => dialog.getByRole('button', { name: 'Lưu', exact: true }).click());
  await dialog.waitFor({ state: 'hidden' });
  assert.equal(mutations.at(-1).method, 'PATCH');
  assert.equal(mutations.at(-1).body.note, 'Ghi chú đã cập nhật');
  await tablist.getByRole('tab', { name: 'Đơn cùng vấn đề', exact: false }).waitFor({ state: 'detached' });
  assert.equal(await tablist.locator('[role="tab"][tabindex="0"]').count(), 1, 'removed active tab retains one tabstop');
  assert.equal(await tablist.getByRole('tab', { selected: true }).innerText(), 'Sản xuất & giá vốn\n1');
  assert.equal(await page.getByRole('table', { name: 'Chi tiết sản xuất' }).isVisible(), true, 'fallback panel matches selected tab');
  const production = tablist.getByRole('tab').first();
  await production.focus();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Shift+Tab');
  assert(await production.evaluate(el => el === document.activeElement), 'Tab/Shift+Tab can re-enter tablist');
  for (const [key, label] of [['ArrowRight', 'Lịch sử đơn'], ['End', 'Email'], ['Home', 'Sản xuất & giá vốn'], ['ArrowLeft', 'Email'], ['Home', 'Sản xuất & giá vốn']]) {
    await page.keyboard.press(key);
    const active = tablist.getByRole('tab', { selected: true });
    assert((await active.innerText()).startsWith(label), key);
    assert(await active.evaluate(el => el.tabIndex === 0 && el === document.activeElement), key);
  }
  if (shots) await page.getByRole('button', { name: 'Đóng thông báo', exact: true }).click();
  if (shots) for (const width of [1280, 2560]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.screenshot({ path: `${shots}/rework-detail-related-removed-${width}-fixture.png`, fullPage: true });
  }
  console.log('PASS dynamic Tabs: PATCH resolves last exception, fallback panel/tabstop, Tab/Shift+Tab and Arrow/Home/End');
  await page.getByRole('button', { name: 'Đổi trạng thái', exact: true }).click();
  await dialog.getByLabel('Mã vận đơn', { exact: true }).fill('QA-TRACK');
  await mutateAndRefresh(() => dialog.getByRole('button', { name: 'Lưu trạng thái', exact: true }).click());
  await dialog.waitFor({ state: 'hidden' });
  assert.equal(mutations.at(-1).body.status, 'Shipped');
  assert.equal(mutations.at(-1).body.trackingNumber, 'QA-TRACK');
  await page.getByRole('button', { name: 'Gửi xưởng', exact: true }).click();
  const download = page.waitForEvent('download');
  await mutateAndRefresh(() => dialog.getByRole('button', { name: 'Gửi xưởng', exact: true }).click());
  await download;
  await dialog.waitFor({ state: 'hidden' });
  assert.equal(mutations.at(-1).path, '/api/admin/orders/9001/send');
  const file = { name: 'qa.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>') };
  await mutateAndRefresh(() => page.getByLabel('Tải tệp mặt sau', { exact: true }).setInputFiles(file));
  await page.getByText('Đã tải tệp mặt sau', { exact: true }).waitFor();
  assert.equal(mutations.at(-1).path, '/api/admin/orders/9001/lines/1/designs');
  await page.getByLabel('Tải tệp mặt trước', { exact: true }).setInputFiles(file);
  await mutateAndRefresh(() => dialog.getByRole('button', { name: 'Thay tệp', exact: true }).click());
  await dialog.waitFor({ state: 'hidden' });
  await page.getByRole('button', { name: 'Xoá tệp mặt trước', exact: true }).click();
  await mutateAndRefresh(() => dialog.getByRole('button', { name: 'Xoá tệp', exact: true }).click());
  await dialog.waitFor({ state: 'hidden' });
  assert.equal(mutations.at(-1).method, 'DELETE');
  assert.equal(mutations.at(-1).path, '/api/admin/orders/9001/lines/1/designs/1');
  console.log('PASS route state, edit, tracking status, send CSV, upload/replace/delete endpoints');
  order.isStripeOrder = true; order.amountChargedCents = 5500; order.refundedCents = 0;
  await reloadDetail(); await page.getByRole('heading', { name: 'QA-9001' }).waitFor();
  await page.getByRole('button', { name: 'Hoàn tiền Stripe', exact: true }).click();
  await dialog.getByRole('button', { name: 'Hoàn một phần', exact: true }).click();
  await dialog.getByLabel('Số tiền hoàn (USD)').fill('5');
  await mutateAndRefresh(() => dialog.getByRole('button', { name: 'Hoàn $5.00', exact: true }).click());
  await dialog.waitFor({ state: 'hidden' });
  assert.equal(mutations.at(-1).path, '/api/admin/orders/9001/refund');
  assert.equal(mutations.at(-1).body.amountCents, 500);
  mutationFails = true;
  await page.getByRole('button', { name: 'Kiểm tra lại đơn tự động', exact: true }).click();
  await dialog.getByRole('button', { name: 'Kiểm tra', exact: true }).click();
  await dialog.getByRole('alert').waitFor();
  assert(await dialog.isVisible());
  await page.keyboard.press('Escape'); mutationFails = false;
  role = 'Support'; order.locked = true;
  await reloadDetail(); await page.getByRole('heading', { name: 'QA-9001' }).waitFor();
  assert.equal(await page.getByRole('button', { name: 'Sửa đơn', exact: true }).count(), 0);
  assert.equal(await page.getByRole('button', { name: 'Gửi xưởng', exact: true }).count(), 0);
  assert.equal(await page.getByRole('button', { name: 'Xoá tệp mặt trước', exact: true }).count(), 0);
  console.log('PASS partial refund cents, failed action feedback and read-only permissions');
  fail = true; delay = 0;
  await reloadDetail();
  await page.getByRole('alert').waitFor({ timeout: 20000 });
  assert.equal(await page.getByRole('link', { name: '← Đơn hàng', exact: true }).getAttribute('href'), '/ops/orders?status=Shipped&page=7&q=QA');
  assert(await page.getByRole('button', { name: 'Thử lại', exact: true }).isVisible());
  if (shots) await page.screenshot({ path: `${shots}/error-1280.png` });
  fail = false;
  await page.getByRole('button', { name: 'Thử lại', exact: true }).click();
  await page.getByRole('heading', { name: 'QA-9001' }).waitFor();
  console.log('PASS error, retry and preserved return');
  for (const [from, expected] of [
    ['/ops/orders/?page=2&date=7', '/ops/orders?page=2&date=7'],
    ['/ops/orders?page=2&date=7&q=A%2BB', '/ops/orders?page=2&date=7&q=A%2BB'],
    ['/ops/orders/', '/ops/orders'],
    ['/ops/orders/9002?page=9', '/ops/orders?status=Pending&page=3'],
    ['https://example.test/ops/orders/?page=9', '/ops/orders?status=Pending&page=3'],
    ['//example.test/ops/orders?page=9', '/ops/orders?status=Pending&page=3'],
    ['/ops/orders//?page=9', '/ops/orders?status=Pending&page=3'],
  ]) {
    await page.evaluate(from => history.replaceState({ ...history.state, usr: { from } }, ''), from);
    await reloadDetail();
    await page.getByRole('heading', { name: 'QA-9001' }).waitFor();
    assert.equal(await page.getByRole('link', { name: '← Đơn hàng', exact: true }).getAttribute('href'), expected, `safe return: ${from}`);
  }
  console.log('PASS return URL: trailing slash canonicalized, exact query preserved; nested/external paths rejected');
  await page.waitForLoadState('networkidle');
  await context.close();
} finally { await browser.close(); }
assertBrowserDiagnostics();
console.log('PASS shared diagnostics gate: no unexpected page/console/HTTP/request/mutation errors');
