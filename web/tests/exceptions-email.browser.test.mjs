import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { launchChromium, browserDiagnosticsSnapshot } from './playwright-browser.mjs';

// Route-isolated synthetic data only: no real order IDs, credentials or writes.
const id = 99173;
const longUrl = `https://orders.example.test/confirm/${'confirmation'.repeat(18)}?reference=${'fixture'.repeat(16)}`;
const recipient = `${'customer'.repeat(7)}@example.test`;
const draft = `Chào bạn,\nVui lòng xem phương án thay thế tại ${longUrl}\nCảm ơn bạn đã chờ xác nhận.`;
const item = { id, orderId: id, orderCode: 'QA-EMAIL-LAYOUT', code: 'OutOfStock', status: 'Open', dueAt: '2030-12-01T00:00:00Z', createdAt: '2026-11-01T00:00:00Z', detail: 'Cần xác nhận màu thay thế trước khi gửi xưởng.', source: 'System', summary: 'Kiểm tra màu thay thế' };
const detail = { ...item, agentStatus: 'Idle', order: { id, code: item.orderCode, name: 'Synthetic layout customer', email: recipient, status: 'NeedsAction', total: 54, editableUntil: item.dueAt, address: 'Fixture address', address1: 'Fixture address', city: 'Test', state: 'CA', zip: '00000' }, line: { id, productName: 'Fixture graphic hoodie', sku: 'QA-ONLY', blankName: 'Hoodie', color: 'Black', size: 'M', qty: 1 }, proposals: [{ id, rank: 1, title: 'Liên hệ khách xác nhận', changes: [], reason: 'Chờ khách xác nhận màu thay thế.', confidence: .8, costDelta: 0, priceDelta: 0, needsCustomerConsent: false, customerMessage: draft, decision: 'Pending', groupKey: 'qa-email', isActionable: false }], history: [], sameGroup: 0 };
const emails = [
  { to: recipient, subject: `Xác nhận phương án thay thế ${'orderReference'.repeat(12)}`, body: draft, sentAt: null, deliveryStatus: 'notConfigured' },
  { to: 'customer@example.test', subject: 'Cập nhật đơn hàng đang chờ xác nhận', body: `Đường dẫn xác nhận:\n${longUrl}`, sentAt: null, deliveryStatus: 'queued' },
  { to: recipient, subject: 'Thông báo cần gửi lại', body: draft, sentAt: null, deliveryStatus: 'failed' },
  { to: 'customer@example.test', subject: 'Xác nhận đã nhận yêu cầu', body: draft, sentAt: '2026-11-01T12:00:00Z', deliveryStatus: 'sent' },
];
const evidence = process.env.EMAIL_EVIDENCE_DIR;
let server, browser, origin;
const proof = { kind: 'real-browser/synthetic-route-fixture', geometry: [], mutations: [], unexpectedApis: [], pageErrors: [], consoleErrors: [], browserPids: [] };
before(async () => {
  if (evidence) await mkdir(evidence, { recursive: true });
  server = await createServer({ root: fileURLToPath(new URL('../', import.meta.url)), server: { host: '127.0.0.1', port: 0, strictPort: false, hmr: false, watch: null } });
  await server.listen();
  origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  browser = await launchChromium();
  const cdp = await browser.newBrowserCDPSession();
  proof.browserPids = (await cdp.send('SystemInfo.getProcessInfo')).processInfo.map(p => p.id);
  await cdp.detach();
});
after(async () => {
  await browser?.close();
  await server?.close();
  if (evidence) await writeFile(`${evidence}/geometry.json`, JSON.stringify(proof, null, 2));
});

for (const width of [390, 1440, 1280, 2560]) {
  test(`email content stays within its own parent at ${width}px, both sidebar states`, async () => {
    const context = await browser.newContext({ viewport: { width, height: 844 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
    try {
      await context.addInitScript(fixtureOrigin => {
        if (location.origin !== fixtureOrigin) return;
        localStorage.setItem('tr_token', 'fixture-only-not-a-real-token');
      }, origin);
      const page = await context.newPage();
      page.on('pageerror', error => proof.pageErrors.push(error.message));
      page.on('console', message => { if (message.type() === 'error') proof.consoleErrors.push(message.text()); });
      await page.route('**/api/**', async route => {
        const req = route.request();
        const path = new URL(req.url()).pathname;
        if (req.method() !== 'GET') { proof.mutations.push({ path, method: req.method() }); return route.abort(); }
        const responses = { '/api/auth/me': { id, name: 'Layout fixture', role: 'Admin' }, '/api/admin/meta': { orders: 0, exceptions: 1, inbox: 0, suppliers: [] }, '/api/admin/exceptions': [item], [`/api/admin/exceptions/${id}`]: detail, [`/api/admin/orders/${id}`]: { emails } };
        if (!(path in responses)) proof.unexpectedApis.push(path);
        return route.fulfill({ json: responses[path] ?? [] });
      });
      await page.goto(`${origin}/ops/exceptions?id=${id}`);
      await page.locator('.ex-tabs').waitFor();
      await page.getByRole('tab', { name: /Hội thoại/ }).click();
      await page.locator('.ex-email-item').nth(4).waitFor();
      await page.evaluate(() => document.fonts.ready);
      for (const expanded of [false, true]) {
        if (expanded) await page.locator('.side').hover();
        else await page.mouse.move(width - 1, 1);
        await page.waitForTimeout(350);
        await page.locator('.ex-email-item').last().scrollIntoViewIfNeeded();
        const result = await page.locator('.ex-email-item').evaluateAll(cards => cards.map(card => {
          const rect = n => { const r = n.getBoundingClientRect(); return { left: r.left, right: r.right, width: r.width }; };
          const content = n => { const r = rect(n), s = getComputedStyle(n); return { left: r.left + parseFloat(s.borderLeftWidth) + parseFloat(s.paddingLeft), right: r.right - parseFloat(s.borderRightWidth) - parseFloat(s.paddingRight) }; };
          const parent = content(card.parentElement);
          const own = content(card);
          const textOverflow = [];
          const walker = document.createTreeWalker(card, NodeFilter.SHOW_TEXT);
          while (walker.nextNode()) {
            const range = document.createRange(); range.selectNodeContents(walker.currentNode);
            for (const r of range.getClientRects()) if (r.width && (r.left < own.left - 1 || r.right > own.right + 1)) textOverflow.push({ left: r.left, right: r.right });
          }
          return { card: rect(card), parent, own, textOverflow, children: [...card.children].map(n => ({ ...rect(n), scroll: n.scrollWidth, client: n.clientWidth })), badges: [...card.querySelectorAll('.tag')].map(n => ({ text: n.textContent, ...rect(n), scroll: n.scrollWidth, client: n.clientWidth })) };
        }));
        const sidebarWidth = await page.locator('.side').evaluate(n => n.getBoundingClientRect().width);
        assert.ok(expanded ? sidebarWidth > 200 : sidebarWidth < 100, `sidebar state must really be ${expanded ? 'expanded' : 'collapsed'} (${sidebarWidth}px)`);
        proof.geometry.push({ width, expanded, sidebarWidth, cards: result });
        if (evidence) await page.screenshot({ path: `${evidence}/emails-${width}-${expanded ? 'expanded' : 'collapsed'}.png`, animations: 'disabled' });
        for (const [index, r] of result.entries()) {
          assert.ok(r.card.left >= r.parent.left - 1 && r.card.right <= r.parent.right + 1, `card ${index} must fit parent: ${JSON.stringify(r)}`);
          assert.deepEqual(r.textOverflow, [], `card ${index} text must wrap inside card`);
          for (const child of r.children) assert.ok(child.left >= r.own.left - 1 && child.right <= r.own.right + 1 && child.scroll <= child.client + 1, `card ${index} child must not clip`);
          for (const badge of r.badges) assert.ok(badge.left >= r.own.left - 1 && badge.right <= r.own.right + 1 && badge.scroll <= badge.client + 1, `${badge.text} must be fully readable`);
        }
        // Prove status text fits every clipping ancestor, not just document.scrollWidth.
        for (const status of ['Chưa gửi', 'Đang chờ gửi', 'Gửi thất bại']) {
          const badge = page.locator('.ex-email-item .tag').getByText(status, { exact: true });
          await badge.scrollIntoViewIfNeeded();
          const visibility = await badge.evaluate(node => {
            const b = node.getBoundingClientRect();
            let left = 0, right = innerWidth, top = 0, bottom = innerHeight;
            for (let p = node.parentElement; p; p = p.parentElement) {
              const s = getComputedStyle(p), r = p.getBoundingClientRect();
              if (/(auto|scroll|hidden|clip)/.test(s.overflowX)) { left = Math.max(left, r.left + p.clientLeft); right = Math.min(right, r.left + p.clientLeft + p.clientWidth); }
              if (/(auto|scroll|hidden|clip)/.test(s.overflowY)) { top = Math.max(top, r.top + p.clientTop); bottom = Math.min(bottom, r.top + p.clientTop + p.clientHeight); }
            }
            return { visible: b.left >= left - 1 && b.right <= right + 1 && b.top >= top - 1 && b.bottom <= bottom + 1, left, right, top, bottom, badge: { left: b.left, right: b.right, top: b.top, bottom: b.bottom } };
          });
          assert.ok(visibility.visible, `${status} clipped by ancestor: ${JSON.stringify(visibility)}`);
          if (evidence && status === 'Chưa gửi') await page.screenshot({ path: `${evidence}/unsent-${width}-${expanded ? 'expanded' : 'collapsed'}.png`, animations: 'disabled' });
        }
        // Tabs remain a separate, intentional local scroller and stay clickable.
        const tabs = page.locator('.ex-tabs');
        await tabs.getByRole('tab', { name: /Điều kiện/ }).click();
        await tabs.getByRole('tab', { name: /Hội thoại/ }).click();
        assert.equal(await tabs.getByRole('tab', { name: /Hội thoại/ }).getAttribute('aria-selected'), 'true');
        if (!expanded && width === 390) assert.ok(await tabs.evaluate(n => n.scrollWidth > n.clientWidth));
      }
      assert.deepEqual(proof.mutations, []);
      assert.deepEqual(proof.unexpectedApis, []);
      assert.deepEqual(proof.pageErrors, []);
      assert.deepEqual(proof.consoleErrors, []);
    } finally { await context.close(); }
    // Shared instrumentation starts on context's page event, before newPage resolves.
    // Check it after teardown so early init and late route errors cannot go missing.
    proof.sharedDiagnostics = browserDiagnosticsSnapshot();
    for (const category of ['pageErrors', 'unexpectedHttpErrors', 'unexpectedRequestFailures', 'unexpectedConsoleErrors', 'unexpectedMutationAttempts']) {
      assert.deepEqual(proof.sharedDiagnostics[category], [], `shared ${category} must stay empty across the full page lifecycle`);
    }
  });
}
