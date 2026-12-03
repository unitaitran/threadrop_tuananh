/**
 * Kiểm tra primitive Ops trên bản chạy thật, dùng fixture API (KHÔNG đăng nhập
 * vào DB thật, KHÔNG ghi dữ liệu). Mục tiêu task t_75bec19e: primitives render
 * đúng và các trang Ops sẵn có (chưa refactor) không bị hỏng.
 *
 * Chạy: STORE_ORIGIN=http://localhost:5299 node scripts/ops-primitives-check.mjs
 */
import { mkdir } from 'node:fs/promises';
import { launchChromium, expectFixtureResponse, browserDiagnosticsSnapshot } from '../tests/playwright-browser.mjs';

const origin = process.env.STORE_ORIGIN || 'http://localhost:5299';
const shots = process.env.OPS_SHOTS;
const results = [];
const problems = [];

function check(name, ok, detail = '') {
  results.push({ name, ok, detail });
  if (!ok) problems.push(`${name}${detail ? ` — ${detail}` : ''}`);
}

async function setup(browser, width = 1440) {
  const context = await browser.newContext({ viewport: { width, height: 1000 } });
  // Mặc định coi như đã đăng nhập (Admin) để vào được shell Ops.
  await context.addInitScript((o) => {
    if (location.origin === o) localStorage.setItem('tr_token', 'isolated-ui-fixture');
  }, new URL(origin).origin);
  const page = await context.newPage();
  const calls = [];
  let authed = true;
  await page.route('**/api/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname;
    calls.push({ path, query: Object.fromEntries(url.searchParams), method: req.method() });
    // Trả 401 cho /api/auth/me để kiểm trang đăng nhập mà không cần credential.
    if (!authed && path === '/api/auth/me') {
      expectFixtureResponse(req, 401);
      return route.fulfill({ status: 401, json: { title: 'Unauthorized' } });
    }
    let data = [];
    if (path === '/api/auth/me') data = { id: 1, name: 'Nhân viên QA', role: 'Admin' };
    else if (path === '/api/admin/meta') data = { orders: 45, exceptions: 2, inbox: 3, suppliers: [{ id: 1, name: 'Printful', code: 'PF', isActive: true }] };
    // Đầy đủ hình dạng mà Shipments/Reports đọc, để bắt lỗi do CSS không che mất.
    else if (path === '/api/admin/shipments') data = {
      items: [{
        id: 1, code: 'TR-1045', customerName: 'Khách QA', email: 'qa@example.test', channel: 'web',
        supplierId: 1, supplierName: 'Printful', orderStatus: 'SentToSupplier', shipmentStatus: 'Processing',
        trackingNumber: 'TRK-1', carrier: 'USPS', trackingUrl: 'https://example.test/t/1',
        sentToSupplierAt: '2026-11-29T03:30:00Z', shippedAt: null, deliveredAt: null,
        orderTotal: 39.5, items: 1, city: 'Portland', state: 'OR',
      }],
      counts: { all: 1, processing: 1, shipped: 0, delivered: 0 },
    };
    else if (path === '/api/admin/dashboard') data = {
      days: 7, closedAt: '2026-11-30T12:00:00Z', from: '2026-11-23T12:00:00Z',
      kpi: { orders: 40, ordersPrev: 35, revenue: 1580, revenuePrev: 1400, exceptionRate: 2, openExceptions: 2, aiApproved: 30, aiEdited: 2, aiRejected: 1, aiDecided: 33, late: 1, lateAfterDays: 3, unread: 2, needHuman: 1 },
      statusCounts: [{ status: 'Shipped', n: 20 }, { status: 'Pending', n: 20 }],
      exceptionsByType: [{ code: 'ADDRESS_INVALID', n: 2 }],
      lateBySupplier: [{ supplier: 'Printful', inProduction: 10, late: 1, lateRate: 10, avgDays: 3, oldest: { id: 1, code: 'TR-1040', days: 5 } }],
      byDay: [{ date: '2026-11-29', orders: 12, revenue: 480 }],
      support: { topIntents: [{ intent: 'size', n: 5 }, { intent: 'order_status', n: 3 }] },
    };
    else if (path === '/api/admin/inbox') data = {
      items: [{
        id: 1, customerName: 'Khách QA', email: 'qa@example.test', channel: 'web', status: 'Open',
        lastMessageAt: '2026-11-30T11:00:00Z', unread: 1, preview: 'Hỏi size áo', needsHuman: true,
      }],
      total: 1, offset: 0, hasMore: false,
    };
    else if (/^\/api\/admin\/inbox\/\d+$/.test(path)) data = {
      id: 1, customerName: 'Khách QA', customerEmail: 'qa@example.test', status: 'Open',
      orderVerified: false, ordersCount: 0,
      messages: [{
        id: 1, role: 'Customer', body: 'Còn size M không?', createdAt: '2026-11-30T11:00:00Z',
        authorName: 'Khách QA', attachments: [],
      }],
      suggestions: [],
    };
    else if (path === '/api/admin/orders') data = {
      items: Array.from({ length: 20 }, (_, i) => ({
        id: i + 1, code: `TR-${1045 - i}`, name: `Khách ${i + 1}`, email: `qa${i + 1}@example.test`,
        status: 'Shipped', total: 39.5, placedAt: '2026-11-29T03:30:00Z', channel: 'web', supplier: 'Printful',
        lines: [], checks: [], allowed: [],
      })),
      total: 45, page: 1, pageSize: 20,
      counts: { NeedReview: 12, SentToSupplier: 11, Shipped: 11, Pending: 11 }, approvable: 12,
      updatedAt: '2026-11-30T12:00:00Z',
    };
    return route.fulfill({ json: data });
  });
  return { page, context, calls, setAuthed: (v) => { authed = v; } };
}

async function ready(page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
}

// CSS kiểm được bằng computed style — không cần so ảnh.
const styleOf = (page, selector, prop) => page.evaluate(
  ([sel, p]) => {
    const el = document.querySelector(sel);
    return el ? getComputedStyle(el).getPropertyValue(p).trim() : null;
  },
  [selector, prop],
);

const browser = await launchChromium();
try {
  const { page, context, setAuthed } = await setup(browser);
  try {
    // ---------- 1. Shell + trang Orders cũ vẫn render ----------
    await page.goto(`${origin}/ops/orders`);
    await page.locator('.ops-app').waitFor({ timeout: 20000 });
    check('shell .ops-app render', true);
    check('sidebar 9 mục điều hướng', (await page.locator('.side-nav a').count()) === 9, `count=${await page.locator('.side-nav a').count()}`);
    check('sidebar có nhãn nhóm', (await page.locator('.nav-group-label').count()) >= 3);
    const activeBg = await styleOf(page, '.side-nav a.on', 'background-color');
    check('item active có nền nhạt', activeBg && activeBg !== 'rgba(0, 0, 0, 0)', activeBg);
    const activeShadow = await styleOf(page, '.side-nav a.on', 'box-shadow');
    check('item active có chỉ báo trái', !!activeShadow && activeShadow.includes('inset'), activeShadow);
    check('font Ops là Inter', (await styleOf(page, '.ops-app', 'font-family')).includes('Inter'));
    const dash = await page.locator('.page, .ops-page').first().evaluate((el) => {
      const s = getComputedStyle(el);
      return { pad: s.paddingTop, gap: s.rowGap };
    });
    check('khung trang có padding trên', dash.pad !== '0px', JSON.stringify(dash));
    await ready(page);
    if (shots) {
      await mkdir(shots, { recursive: true });
      await page.screenshot({ path: `${shots}/ops-orders-1440.png`, fullPage: true });
    }

    // ---------- 2. Trang chưa refactor vẫn dựng được ----------
    for (const [route] of [
      ['/ops/products', 'Sản phẩm'],
      ['/ops/shipments', 'Vận đơn'],
      ['/ops/suppliers', 'Xưởng'],
      ['/ops/settings', 'Cài đặt'],
      ['/ops/reports', 'Báo cáo'],
      ['/ops/exceptions', ''],
      ['/ops/inbox', ''],
    ]) {
      await page.goto(`${origin}${route}`);
      await page.locator('.ops-app .main').waitFor({ timeout: 20000 });
      await page.waitForTimeout(700);
      const text = await page.locator('.ops-app .main').innerText();
      check(`${route} render nội dung`, text.trim().length > 20, `len=${text.length}`);
      check(`${route} không có lỗi runtime`, !/Uncaught|Cannot read|is not a function/i.test(text));
    }

    // ---------- 3. Trang đăng nhập (401 fixture, không cần credential) ----------
    context.clearCookies().catch(() => {});
    setAuthed(false);
    await page.goto(`${origin}/threadropadmin`);
    await page.locator('.ops-auth-wrap').waitFor({ timeout: 20000 });

    // Login dùng Input/Button mới
    const loginRadius = await styleOf(page, '.ops-auth-wrap .ops-input', 'border-radius');
    check('login input dùng radius token', loginRadius === '8px', loginRadius);
    const loginBtn = await styleOf(page, '.ops-auth-wrap .ops-btn[data-variant="primary"]', 'background-color');
    check('login nút chính nền teal', loginBtn === 'rgb(15, 122, 94)', loginBtn);
    const loginFont = await styleOf(page, '.ops-auth-wrap .ops-input', 'font-family');
    check('login dùng font Ops', loginFont.includes('Inter'), loginFont);
    if (shots) {
      await mkdir(shots, { recursive: true });
      await page.screenshot({ path: `${shots}/ops-login-1440.png`, fullPage: true });
    }
    setAuthed(true);

    // ---------- 4. Modal phủ toàn viewport ----------
    await page.goto(`${origin}/ops/orders`);
    await page.locator('.ops-app').waitFor({ timeout: 20000 });
    // Mở hộp xác nhận "Duyệt nhanh" (có fixture approvable=12).
    const trigger = page.getByRole('button', { name: /Duyệt nhanh/ }).first();
    if (await trigger.count()) {
      await trigger.click({ timeout: 5000 }).catch(() => {});
      await page.locator('.ops-modal-bg').waitFor({ timeout: 5000 }).catch(() => {});
      if (await page.locator('.ops-modal-bg').count()) {
        const box = await page.locator('.ops-modal-bg').boundingBox();
        const vp = page.viewportSize();
        check('modal backdrop phủ toàn viewport', !!box && !!vp && box.width >= vp.width && box.height >= vp.height, JSON.stringify({ box, vp }));
        const pos = await styleOf(page, '.ops-modal-bg', 'position');
        check('modal backdrop position fixed', pos === 'fixed', pos);
        const blur = await styleOf(page, '.ops-modal-bg', 'backdrop-filter');
        check('modal backdrop có làm mờ', !!blur && blur !== 'none', blur);
        const bg = await styleOf(page, '.ops-modal-bg', 'background-color');
        check('modal backdrop có nền mờ', !!bg && bg !== 'rgba(0, 0, 0, 0)', bg);
        if (shots) await page.screenshot({ path: `${shots}/ops-modal-1440.png` });
        // Esc đóng
        await page.keyboard.press('Escape');
        await page.waitForTimeout(400);
        check('Esc đóng modal', (await page.locator('.ops-modal-bg').count()) === 0);
        // Mở lại và bấm ra ngoài để đóng
        await trigger.click({ timeout: 5000 }).catch(() => {});
        await page.locator('.ops-modal-bg').waitFor({ timeout: 5000 }).catch(() => {});
        if (await page.locator('.ops-modal-bg').count()) {
          await page.mouse.click(12, 12);
          await page.waitForTimeout(400);
          check('bấm ra ngoài đóng modal', (await page.locator('.ops-modal-bg').count()) === 0);
        } else {
          check('mở lại modal lần 2', false);
        }
      } else {
        check('mở được modal', false, 'không tìm thấy .ops-modal-bg');
      }
    } else {
      check('có nút mở modal trên Orders', false);
    }

    // ---------- 5. Console/page error ----------
    const diag = browserDiagnosticsSnapshot();
    // Chromium tự log "Failed to load resource: 401" cho request 401 mà fixture cố
    // tình trả về để kiểm trang đăng nhập — không phải lỗi của ứng dụng.
    const unexpectedConsole = diag.unexpectedConsoleErrors.filter(
      (entry) => !(entry.resourceUrl || '').endsWith('/api/auth/me'),
    );
    check('không có pageError', diag.pageErrors.length === 0, JSON.stringify(diag.pageErrors.slice(0, 3)));
    check('không có console error lạ', unexpectedConsole.length === 0, JSON.stringify(unexpectedConsole.slice(0, 3)));
    check('không có HTTP error ngoài fixture', diag.unexpectedHttpErrors.length === 0, JSON.stringify(diag.unexpectedHttpErrors.slice(0, 3)));
  } finally {
    await context.close();
  }
} finally {
  await browser.close();
}

const pass = results.filter((r) => r.ok).length;
console.log(results.map((r) => `${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.detail ? ` (${r.detail})` : ''}`).join('\n'));
console.log(`\n${pass}/${results.length} PASS`);
if (problems.length) {
  console.error(`\nFAILURES:\n${problems.join('\n')}`);
  process.exit(1);
}
