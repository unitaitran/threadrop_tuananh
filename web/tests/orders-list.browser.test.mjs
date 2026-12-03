import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { launchChromium, expectFixtureResponse, assertBrowserDiagnostics, injectBrowserDiagnosticSentinel } from './playwright-browser.mjs';

const origin = process.env.STORE_ORIGIN || 'http://localhost:5299';
after(() => assertBrowserDiagnostics());
async function setup(browser) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 1000 } });
  await context.addInitScript(o => {
    if (location.origin === o) localStorage.setItem('tr_token', 'orders-fixture-only');
  }, new URL(origin).origin);
  const page = await context.newPage();
  await injectBrowserDiagnosticSentinel(page);
  const calls = [];
  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url());
    calls.push({ path: url.pathname, query: Object.fromEntries(url.searchParams), body: route.request().postDataJSON() });
    let json = [];
    if (url.pathname === '/api/auth/me') json = { id: 1, name: 'QA', role: 'Admin' };
    if (url.pathname === '/api/admin/meta') json = { orders: 125, exceptions: 0, inbox: 0, suppliers: [] };
    if (url.pathname === '/api/admin/orders') {
      const size = Number(url.searchParams.get('pageSize') || 20);
      const current = Number(url.searchParams.get('page') || 1);
      json = { items: Array.from({ length: Math.min(size, Math.max(0, 125 - (current - 1) * size)) }, (_, i) => {
        const id = (current - 1) * size + i + 1;
        return { id, code: `TR-${id}`, name: `Khách kiểm thử tên dài ${url.searchParams.get('q') ?? ''}`, email: 'qa@example.test', status: 'NeedReview', total: 39.5, placedAt: '2026-11-29T03:30:00Z', channel: 'web', shippingMethod: 'Standard', staffNote: id % 5 === 0 ? 'Khách dặn gói kỹ, giao giờ hành chính' : id % 5 === 1 ? 'Ghi chú dài cần xem đầy đủ. '.repeat(14) : '', lines: [], checks: [], allowed: ['Pending', 'Cancelled'] };
      }), total: 125, page: current, pageSize: size, counts: { NeedReview: 125 }, approvable: 125, updatedAt: '2026-11-30T12:00:00Z' };
    }
    await route.fulfill({ json });
  });
  return { context, page, calls };
}

test('Orders: server pagination sizes and URL reload/back', { timeout: 45000 }, async () => {
  const browser = await launchChromium();
  try {
    const { page, calls } = await setup(browser);
    await page.goto(`${origin}/ops/orders`);
    const size = page.getByLabel('Số dòng mỗi trang');
    await size.waitFor({ timeout: 6000 });
    await size.selectOption('50');
    await page.waitForFunction(() => document.querySelectorAll('tbody tr.ord-row').length === 50);
    assert.equal(calls.filter(x => x.path === '/api/admin/orders').at(-1).query.pageSize, '50');
    await page.getByRole('button', { name: 'Sau', exact: true }).click();
    await page.waitForURL('**page=2*');
    await page.getByRole('button', { name: 'TR-51', exact: true }).waitFor();
    await page.waitForLoadState('networkidle');
    await page.reload();
    await page.getByRole('button', { name: 'TR-51', exact: true }).waitFor();
    assert.equal(await size.inputValue(), '50');
    await page.goBack();
    await page.getByRole('button', { name: 'TR-1', exact: true }).waitFor();
    assert.equal(new URL(page.url()).searchParams.get('pageSize'), '50');
  } finally { await browser.close(); }
});

test('Orders: page selection and search restored on Back', { timeout: 45000 }, async () => {
  const browser = await launchChromium();
  try {
    const { page } = await setup(browser);
    await page.goto(`${origin}/ops/orders?q=first`);
    await page.getByRole('checkbox', { name: 'Chọn đơn TR-1', exact: true }).check({ timeout: 6000 });
    const all = page.getByRole('checkbox', { name: 'Chọn tất cả trên trang', exact: true });
    assert.equal(await all.evaluate(el => el.indeterminate), true);
    await all.check();
    assert.equal(await page.getByRole('checkbox', { checked: true }).count(), 21);
    await page.getByRole('button', { name: 'Xuất CSV đã chọn (20)', exact: true }).waitFor();
    await page.getByRole('button', { name: 'Bỏ chọn', exact: true }).click();
    await page.getByPlaceholder('Tìm mã đơn, email, SKU…').fill('second');
    await page.getByRole('button', { name: 'Tìm', exact: true }).click();
    await page.waitForURL('**q=second');
    await page.waitForLoadState('networkidle');
    await page.goBack();
    await page.waitForFunction(() => document.querySelector('input[placeholder="Tìm mã đơn, email, SKU…"]').value === 'first');
    await page.keyboard.press('/');
    assert.equal(await page.getByPlaceholder('Tìm mã đơn, email, SKU…').evaluate(el => el === document.activeElement), true);
  } finally { await browser.close(); }
});

test('Orders: immediate Back/Forward stays URL-driven with held and cached requests', { timeout: 30000 }, async () => {
  const browser = await launchChromium();
  let release;
  try {
    const { page, calls } = await setup(browser);
    let hold = false;
    let markSecond;
    const secondRequest = new Promise(resolve => { markSecond = resolve; });
    const gate = new Promise(resolve => { release = resolve; });
    await page.route('**/api/admin/orders?*', async route => {
      if (hold && new URL(route.request().url()).searchParams.get('q') === 'second') { markSecond(); await gate; }
      return route.fallback();
    });
    await page.goto(`${origin}/ops/orders?q=first`);
    const input = page.getByRole('searchbox', { name: 'Tìm đơn hàng' });
    await page.getByLabel('Chọn đơn TR-1', { exact: true }).check();
    hold = true;
    await input.fill('second');
    // Submit and history traversal in one browser task: no wait/networkidle can hide the race.
    await page.locator('form.orders-search').evaluate(form => { form.requestSubmit(); history.back(); });
    await page.waitForURL('**q=first');
    await page.waitForFunction(() => document.querySelector('input[type="search"]').value === 'first', null, { timeout: 6000 });
    assert.equal(await page.getByRole('checkbox', { checked: true }).count(), 0);
    assert.equal(calls.filter(x => x.path === '/api/admin/orders').at(-1).query.q, 'first');
    await page.goForward();
    await secondRequest;
    await page.waitForFunction(() => document.querySelector('input[type="search"]').value === 'second');
    await page.goBack();
    await page.waitForFunction(() => document.querySelector('input[type="search"]').value === 'first');
    const lateResponse = page.waitForResponse(res => new URL(res.url()).pathname === '/api/admin/orders' && new URL(res.url()).searchParams.get('q') === 'second');
    release();
    await lateResponse;
    assert.equal(await input.inputValue(), 'first', 'late second response cannot overwrite Back');
    await page.getByText('Khách kiểm thử tên dài first', { exact: true }).first().waitFor();
    assert.deepEqual(calls.filter(x => x.path === '/api/admin/orders').map(x => x.query.q), ['first', 'second'], 'API receives the submitted query exactly once');
    const requestCount = calls.filter(x => x.path === '/api/admin/orders').length;
    const traverse = async (direction, query) => {
      await (direction === 'back' ? page.goBack() : page.goForward());
      await page.waitForFunction(q => document.querySelector('input[type="search"]').value === q, query);
      await page.getByText(`Khách kiểm thử tên dài ${query}`, { exact: true }).first().waitFor();
      assert.equal(new URL(page.url()).searchParams.get('q'), query);
      assert.equal(calls.filter(x => x.path === '/api/admin/orders').length, requestCount, 'fresh cache serves the matching API query, without refetch');
    };
    await traverse('forward', 'second');
    await page.waitForFunction(() => document.querySelector('[aria-busy="false"] .orders-table'));
    await page.getByLabel('Chọn đơn TR-1', { exact: true }).check();
    await traverse('back', 'first');
    assert.equal(await page.getByRole('checkbox', { checked: true }).count(), 0);
    await traverse('forward', 'second');
    assert.equal(await page.getByRole('checkbox', { checked: true }).count(), 0);
  } finally { release?.(); await browser.close(); }
});

test('Orders: confirm bulk approval uses existing endpoint and reports partial errors', { timeout: 20000 }, async () => {
  const browser = await launchChromium();
  try {
    const { page } = await setup(browser);
    let body;
    await page.route('**/api/admin/orders/approve', route => {
      body = route.request().postDataJSON();
      return route.fulfill({ json: [{ code: 'TR-1', ok: true }, { code: 'TR-2', ok: false, error: 'Đơn đã thay đổi' }] });
    });
    await page.goto(`${origin}/ops/orders`);
    await page.getByLabel('Chọn đơn TR-1', { exact: true }).check();
    await page.getByLabel('Chọn đơn TR-2', { exact: true }).check();
    await page.getByRole('button', { name: 'Duyệt 2 đơn đủ điều kiện', exact: true }).click();
    assert.equal(body, undefined);
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Duyệt', exact: true }).click();
    await page.getByText('Đã duyệt 1/2 đơn', { exact: false }).waitFor();
    assert.deepEqual(body, { ids: [1, 2] });
    assert.match(await page.locator('.ops-toast').innerText(), /TR-2: Đơn đã thay đổi/);
  } finally { await browser.close(); }
});

test('Orders: selected CSV downloads exact rows and continues after failed export', { timeout: 20000 }, async () => {
  const browser = await launchChromium();
  try {
    const { page } = await setup(browser);
    await page.route('**/api/admin/orders/export.csv?*', async route => {
      const code = new URL(route.request().url()).searchParams.get('q');
      if (code === 'TR-2') { expectFixtureResponse(route.request(), 503); return route.fulfill({ status: 503, json: { title: 'Không thể xuất đơn này' } }); }
      return route.fulfill({ contentType: 'text/csv', body: `code,total\n${code}0,999\n${code},39.50\n` });
    });
    await page.goto(`${origin}/ops/orders`);
    await page.getByLabel('Chọn đơn TR-1', { exact: true }).check();
    await page.getByLabel('Chọn đơn TR-2', { exact: true }).check();
    const pending = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Xuất CSV đã chọn (2)', exact: true }).click();
    const download = await pending;
    const { readFile } = await import('node:fs/promises');
    const csv = await readFile(await download.path(), 'utf8');
    assert.equal(csv, '\uFEFFcode,total\r\nTR-1,39.50\r\n');
    await page.getByText('Đã xuất 1/2 đơn', { exact: false }).waitFor();
  } finally { await browser.close(); }
});

test('Orders: quiet table labels and detail navigation preserves list URL', { timeout: 20000 }, async () => {
  const browser = await launchChromium();
  try {
    const { page } = await setup(browser);
    await page.route('**/api/admin/orders/21', route => route.fulfill({ json: {
      id: 21, code: 'TR-21', email: 'qa@example.test', firstName: 'Khách', lastName: 'fixture', address1: '123 Test Street', city: 'Portland', state: 'OR', zip: '97201', country: 'US', addressVerified: true,
      shippingMethod: 'Standard', subtotal: 39.5, discount: 0, shippingFee: 0, tax: 0, total: 39.5, status: 'NeedReview', channel: 'web', placedAt: '2026-11-29T03:30:00Z', editableUntil: '2027-01-01T00:00:00Z', editable: true, locked: false, allowed: [], lines: [], exceptions: [], audit: [], emails: [],
    } }));
    for (const path of ['/ops/orders?page=2&date=7', '/ops/orders/?page=2&date=7']) {
      await page.goto(`${origin}${path}`);
      await page.getByRole('button', { name: 'TR-21', exact: true }).waitFor();
      assert.equal(await page.getByRole('columnheader', { name: 'Thao tác', exact: true }).count(), 0);
      await page.getByRole('button', { name: '0 sản phẩm', exact: true }).first().waitFor();
      await page.getByRole('button', { name: 'TR-21', exact: true }).click();
      assert.equal(await page.evaluate(() => history.state.usr.from), path);
      await page.getByRole('heading', { name: 'TR-21' }).waitFor();
      await page.getByRole('link', { name: '← Đơn hàng', exact: true }).click();
      await page.getByRole('button', { name: 'TR-21', exact: true }).waitFor();
      assert.equal(new URL(page.url()).pathname + new URL(page.url()).search, '/ops/orders?page=2&date=7');
    }
  } finally { await browser.close(); }
});

test('Orders: readable wrapped notes, expand, textarea PATCH and error feedback', { timeout: 25000 }, async () => {
  const browser = await launchChromium();
  try {
    const { page, calls } = await setup(browser);
    let reject = true;
    await page.route('**/api/admin/orders/21/note', route => {
      calls.push({ path: '/api/admin/orders/21/note', method: route.request().method(), body: route.request().postDataJSON() });
      if (reject) expectFixtureResponse(route.request(), 400);
      return route.fulfill(reject ? { status: 400, json: { title: 'Không lưu được ghi chú kiểm thử' } } : { json: {} });
    });
    await page.goto(`${origin}/ops/orders?page=2`);
    await page.getByLabel('Chọn đơn TR-21', { exact: true }).check();
    const normal = page.locator('tr.ord-row').filter({ has: page.getByRole('button', { name: 'TR-25', exact: true }) });
    const long = page.locator('tr.ord-row').filter({ has: page.getByRole('button', { name: 'TR-21', exact: true }) });
    const directory = new URL('../../_shots/ops-redesign/', import.meta.url);
    for (const width of [1280, 2560, 390]) {
      await page.setViewportSize({ width, height: 1000 });
      await normal.locator('.orders-note-text').waitFor({ timeout: 6000 });
      assert.equal(await normal.locator('.orders-note-text').innerText(), 'Khách dặn gói kỹ, giao giờ hành chính');
      assert(await normal.locator('.orders-note-text').evaluate(el => el.scrollHeight <= el.clientHeight + 1 && el.scrollWidth <= el.clientWidth + 1), `note readable at ${width}`);
      await long.getByRole('button', { name: 'Xem thêm', exact: true }).waitFor();
      if (width !== 390) await page.screenshot({ path: new URL(`rework-orders-page2-selected-${width}-fixture.png`, directory).pathname.replace(/^\/(\w:)/, '$1'), fullPage: true });
    }
    await long.getByRole('button', { name: 'Xem thêm', exact: true }).click();
    assert(await long.locator('.orders-note-text').evaluate(el => el.scrollHeight <= el.clientHeight + 1));
    await long.getByRole('button', { name: 'Thu gọn', exact: true }).click();
    await long.getByRole('button', { name: 'Sửa ghi chú', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Ghi chú nội bộ' });
    const textarea = dialog.getByRole('textbox', { name: 'Ghi chú nội bộ', exact: true });
    assert.equal(await textarea.inputValue(), 'Ghi chú dài cần xem đầy đủ. '.repeat(14));
    for (const width of [1280, 2560]) {
      await page.setViewportSize({ width, height: 1000 });
      assert(await page.locator('.ops-modal-bg').evaluate(el => { const r = el.getBoundingClientRect(); return r.x === 0 && r.y === 0 && r.width === innerWidth && r.height === innerHeight; }));
      await page.screenshot({ path: new URL(`rework-note-edit-${width}-fixture.png`, directory).pathname.replace(/^\/(\w:)/, '$1'), animations: 'disabled' });
    }
    await textarea.fill('Ghi chú mới\nĐọc được nhiều dòng');
    await dialog.getByRole('button', { name: 'Lưu', exact: true }).click();
    await page.getByText('Không lưu được ghi chú kiểm thử', { exact: false }).waitFor();
    assert.equal(await textarea.inputValue(), 'Ghi chú mới\nĐọc được nhiều dòng');
    reject = false;
    await dialog.getByRole('button', { name: 'Lưu', exact: true }).click();
    await dialog.waitFor({ state: 'hidden' });
    assert.deepEqual(calls.filter(x => x.path.endsWith('/21/note')).at(-1), { path: '/api/admin/orders/21/note', method: 'PATCH', body: { staffNote: 'Ghi chú mới\nĐọc được nhiều dòng' } });
  } finally { await browser.close(); }
});

test('Orders: page2 selected responsive screenshots and no document overflow', { timeout: 30000 }, async () => {
  const browser = await launchChromium();
  try {
    const { page } = await setup(browser);
    const { mkdir } = await import('node:fs/promises');
    const directory = new URL('../../_shots/orders-list/', import.meta.url);
    await mkdir(directory, { recursive: true });
    await page.goto(`${origin}/ops/orders?page=2&pageSize=20`);
    await page.getByLabel('Chọn đơn TR-21', { exact: true }).check();
    await page.getByLabel('Chọn đơn TR-22', { exact: true }).check();
    for (const width of [2560, 1280, 390]) {
      await page.setViewportSize({ width, height: 1000 });
      await page.evaluate(() => document.fonts.ready);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `overflow ${width}`);
      await page.screenshot({ path: new URL(`orders-page2-${width}-fixture.png`, directory).pathname.replace(/^\/(\w:)/, '$1'), fullPage: true });
    }
    await page.setViewportSize({ width: 1280, height: 1000 });
    await page.getByRole('button', { name: 'Duyệt 2 đơn đủ điều kiện', exact: true }).click();
    assert.deepEqual(await page.locator('.ops-modal-bg').evaluate(el => { const r = el.getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; }), [0, 0, 1280, 1000]);
    await page.screenshot({ path: new URL('orders-confirm-1280-fixture.png', directory).pathname.replace(/^\/(\w:)/, '$1'), fullPage: true });
  } finally { await browser.close(); }
});

