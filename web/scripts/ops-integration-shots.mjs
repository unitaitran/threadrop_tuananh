// Chụp screenshot THẬT cho bước tích hợp ops-redesign.
// Render thật từ dev server của worktree (mặc định http://localhost:5181) trong Chromium thật;
// dữ liệu đến từ fixture API cô lập (không đụng DB live, không mutation).
import { mkdir } from 'node:fs/promises';
import { launchChromium, preparePageCapture } from '../tests/playwright-browser.mjs';

const origin = process.env.STORE_ORIGIN || 'http://localhost:5181';
const outDir = process.env.OPS_SHOTS || 'D:/threadrop/P-115-ops-redesign/_shots/ops-redesign';
await mkdir(outDir, { recursive: true });

const suppliers = [{ id: 1, name: 'Xưởng Bình Thạnh', isActive: true }, { id: 2, name: 'Xưởng Đông Anh', isActive: true }];
const firstNames = ['Nguyễn', 'Trần', 'Lê', 'Phạm', 'Hoàng', 'Vũ', 'Đặng', 'Bùi'];
const lastNames = ['Minh Anh', 'Thu Hà', 'Quốc Bảo', 'Lan Phương', 'Đức Huy', 'Ngọc Mai', 'Tuấn Kiệt', 'Thảo Vy'];
const statuses = ['NeedReview', 'Exception', 'Pending', 'SentToSupplier', 'Shipped', 'Delivered', 'Cancelled', 'Refunded'];
const LONG = 'Áo thun oversized in hình rất dài tên để kiểm tra xuống dòng tự nhiên';

function line(id, i) {
  return {
    id, productName: i % 3 === 0 ? LONG : ['Áo thun Graphic', 'Hoodie Heavyweight', 'Longsleeve Vintage'][i % 3],
    sku: `TR-TEE-${1000 + id}`, blankName: 'Cotton 240gsm', color: ['Đen', 'Trắng', 'Xanh rêu'][i % 3], size: ['M', 'L', 'XL'][i % 3],
    qty: (i % 3) + 1, unitPrice: 29 + (i % 4) * 10, variantId: id,
    variantOptions: [{ id: 1, label: 'Đen / M', price: 29 }],
    image: '/threadrop_logo.png',
    designs: [{ id: 500 + id, placement: 'Front', fileUrl: '/threadrop_logo.png', fileName: `front-${id}.png`, contentType: 'image/png', source: 'Staff', dpi: i % 5 === 0 ? 180 : 300 }],
  };
}

function order(id) {
  const status = statuses[id % statuses.length];
  const isException = status === 'Exception';
  const firstName = firstNames[id % 8];
  const lastName = lastNames[(id + 3) % 8];
  return {
    id, code: `TR-${String(10000 + id)}`, name: `${firstName} ${lastName}`, firstName, lastName,
    email: `khach${id}@threadrop.test`, status, total: 59 + (id % 7) * 23.5,
    placedAt: `2026-11-${String(28 - (id % 20)).padStart(2, '0')}T${String(8 + (id % 10)).padStart(2, '0')}:15:00Z`,
    editableUntil: '2026-12-20T12:00:00Z', channel: id % 4 === 0 ? 'chatbot' : 'web',
    supplier: suppliers[id % 2].name, shippingMethod: id % 3 === 0 ? 'Express' : 'Standard',
    carrier: status === 'Shipped' ? 'USPS' : null, trackingNumber: status === 'Shipped' ? `9400${id}` : null,
    staffNote: id % 5 === 0 ? 'Khách dặn gói kỹ, giao giờ hành chính' : undefined,
    isStripeOrder: id % 3 === 0, allowed: ['Pending', 'Shipped', 'Cancelled'],
    checks: isException ? ['BLANK_OUT_OF_STOCK'] : [], hasChat: id % 6 === 0,
    lines: [line(id * 10 + 1, id), line(id * 10 + 2, id + 1)].slice(0, id % 2 === 0 ? 2 : 1),
  };
}

const ordersPage = (page, pageSize) => {
  const items = Array.from({ length: pageSize }, (_, i) => order((page - 1) * pageSize + i + 1));
  const counts = { NeedReview: 34, Exception: 7, Pending: 19, SentToSupplier: 26, Shipped: 15, Delivered: 48, Cancelled: 4, Refunded: 2 };
  return { items, total: 155, page, pageSize, counts, updatedAt: '2026-12-01T03:20:00Z', approvable: 12 };
};

const detail = {
  ...order(21),
  // Nhất quán nội bộ: đơn đang có 2 vấn đề mở ⇒ trạng thái Exception, tiền khớp 2 dòng sản phẩm.
  status: 'Exception', total: 92.5,
  subtotal: 87.5, discount: 0, shippingFee: 5, tax: 0,
  address1: '4827 SE Belmont St', city: 'Portland', state: 'OR', zip: '97215', country: 'US', addressVerified: true,
  note: 'Giao giờ hành chính, gọi trước khi giao.', placedAt: '2026-11-29T09:15:00Z',
  editableUntil: '2026-12-20T12:00:00Z', editable: true, locked: false,
  allowed: ['Pending', 'Shipped', 'Cancelled'],
  conversation: { id: 7, status: 'Open' },
  exceptions: [
    { id: 1, code: 'BLANK_OUT_OF_STOCK', status: 'Open', detail: 'Blank Cotton 240gsm màu Xanh rêu size L đang hết, xưởng báo bổ sung trong 2 ngày.', source: 'Supplier', createdAt: '2026-11-30T02:10:00Z', dueAt: '2026-12-02T02:10:00Z', proposals: 2 },
    { id: 2, code: 'ARTWORK_ISSUE', status: 'Open', detail: 'File in mặt sau 180 dpi, dưới ngưỡng 300 dpi.', source: 'AutoCheck', createdAt: '2026-11-30T06:40:00Z', dueAt: '2026-12-03T06:40:00Z', proposals: 1 },
  ],
  audit: [
    { at: '2026-11-29T09:15:00Z', actor: 'khach21@threadrop.test', action: 'Đơn được tạo từ cửa hàng trực tuyến' },
    { at: '2026-11-29T09:16:00Z', actor: 'system', action: 'Kiểm tra tự động: 1 vấn đề cần xử lý' },
    { at: '2026-11-30T02:12:00Z', actor: 'ops@threadrop.local', action: 'Chuyển trạng thái NeedReview → Pending' },
  ],
  emails: [
    { id: 1, to: 'khach21@threadrop.test', subject: 'Threadrop · Đã nhận đơn TR-10021', body: 'Cảm ơn bạn đã đặt hàng. Chúng tôi sẽ thông báo khi đơn được gửi xưởng.', createdAt: '2026-11-29T09:15:30Z', sentAt: '2026-11-29T09:15:35Z', deliveryAttempts: 1, nextAttemptAt: null, lastDeliveryError: null, deliveryStatus: 'sent' },
    { id: 2, to: 'khach21@threadrop.test', subject: 'Threadrop · Đơn TR-10021 đang được sản xuất', body: 'Đơn của bạn đã vào sản xuất.', createdAt: '2026-11-30T02:12:10Z', sentAt: '2026-11-30T02:12:14Z', deliveryAttempts: 1, nextAttemptAt: null, lastDeliveryError: null, deliveryStatus: 'sent' },
  ],
};

async function makeContext(browser, { width, height = 1080, token = 'ops-shots-fixture' }) {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1 });
  if (token) await context.addInitScript((t) => localStorage.setItem('tr_token', t), token);
  return context;
}

async function routeFixture(page, opts) {
  await page.route('**/api/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname;
    const method = req.method();
    if (method !== 'GET') return route.fulfill({ status: 405, json: { title: 'Fixture chỉ đọc' } });
    if (path === '/api/auth/me') return route.fulfill({ json: { id: 1, name: 'Linh Trần', role: 'Ops' } });
    if (path === '/api/admin/meta') return route.fulfill({ json: { orders: 155, exceptions: 7, inbox: 3, suppliers } });
    if (path === '/api/admin/orders') {
      if (opts.ordersMode === 'error') return route.fulfill({ status: 500, json: { title: 'Không xử lý được yêu cầu' } });
      const page = Number(url.searchParams.get('page') || 1);
      const pageSize = Number(url.searchParams.get('pageSize') || 20);
      if (opts.ordersMode === 'empty') return route.fulfill({ json: { items: [], total: 0, page, pageSize, counts: {}, updatedAt: '2026-12-01T03:20:00Z', approvable: 0 } });
      return route.fulfill({ json: ordersPage(page, pageSize) });
    }
    const m = path.match(/^\/api\/admin\/orders\/(\d+)$/);
    if (m) return route.fulfill({ json: { ...detail, id: Number(m[1]) } });
    if (path === '/api/admin/exceptions') return route.fulfill({ json: { items: [], total: 0 } });
    return route.fulfill({ json: {} });
  });
}

const saved = [];
async function shoot(page, name, { viewportOnly = false } = {}) {
  await preparePageCapture(page);
  const path = `${outDir}/${name}`;
  // Modal/backdrop: chụp đúng viewport để ảnh chứng minh lớp phủ fixed phủ hết màn hình;
  // fullPage sẽ nối dài trang và lớp phủ chỉ chiếm phần viewport đầu.
  await page.screenshot({ path, fullPage: !viewportOnly });
  saved.push(path);
  console.log('saved', name);
}

const browser = await launchChromium();
try {
  // ---------- Orders: dữ liệu + đã tick + trang 2 ----------
  for (const width of [2560, 1280]) {
    const context = await makeContext(browser, { width });
    const page = await context.newPage();
    await routeFixture(page, {});
    await page.goto(`${origin}/ops/orders?page=2`);
    await page.getByRole('checkbox', { name: 'Chọn đơn TR-10021', exact: true }).waitFor({ timeout: 15000 });
    // Chọn 4 dòng nằm trong vùng nhìn thấy của bảng (bảng cuộn nội bộ, header sticky),
    // để ảnh tự chứng minh "4 đơn đã chọn" khớp đúng 4 dòng đã tick.
    for (const code of ['TR-10021', 'TR-10022', 'TR-10023', 'TR-10024']) {
      await page.getByRole('checkbox', { name: `Chọn đơn ${code}`, exact: true }).check();
    }
    await page.getByRole('region', { name: 'Thao tác hàng loạt' }).waitFor();
    // .check() tự cuộn vùng bảng để lộ checkbox → đưa bảng về đầu trước khi chụp
    await page.evaluate(() => { const w = document.querySelector('.ops-table-wrap'); if (w) w.scrollTop = 0; scrollTo({ top: 0, behavior: 'instant' }); });
    await page.waitForTimeout(150);
    await shoot(page, `after-orders-page2-selected-${width}.png`);

    // Modal mở: kiểm tra backdrop phủ toàn viewport
    await page.getByRole('button', { name: /^Duyệt \d+ đơn đủ điều kiện$/ }).click();
    const dialog = page.getByRole('dialog');
    await dialog.waitFor();
    const bg = await page.locator('.ops-modal-bg').evaluate((el) => {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return { x: r.x, y: r.y, w: Math.round(r.width), h: Math.round(r.height), position: cs.position, vw: innerWidth, vh: innerHeight, blur: cs.backdropFilter };
    });
    console.log(`modal backdrop @${width}`, JSON.stringify(bg));
    if (bg.x !== 0 || bg.y !== 0 || bg.w !== bg.vw || bg.h !== bg.vh || bg.position !== 'fixed') throw new Error(`Backdrop không phủ viewport @${width}: ${JSON.stringify(bg)}`);
    await shoot(page, `after-orders-modal-${width}.png`, { viewportOnly: true });
    await context.close();
  }

  // ---------- Orders: 390px (kiểm chữ không bị cắt) ----------
  {
    const context = await makeContext(browser, { width: 390, height: 844 });
    const page = await context.newPage();
    await routeFixture(page, {});
    await page.goto(`${origin}/ops/orders?page=2`);
    await page.getByRole('checkbox', { name: 'Chọn đơn TR-10021', exact: true }).waitFor({ timeout: 15000 });
    await page.getByRole('checkbox', { name: 'Chọn đơn TR-10021', exact: true }).check();
    const clipped = await page.evaluate(() => {
      const bad = [];
      for (const el of document.querySelectorAll('main *')) {
        if (!el.childElementCount && el.textContent.trim()) {
          const cs = getComputedStyle(el);
          if (cs.overflow === 'hidden' && cs.textOverflow === 'ellipsis' && el.scrollWidth > el.clientWidth + 1) {
            const inTable = el.closest('.ops-table-wrap');
            if (!inTable) bad.push(el.textContent.trim().slice(0, 40));
          }
        }
      }
      return { clipped: bad, docOverflow: document.documentElement.scrollWidth > innerWidth };
    });
    console.log('390 clipped check', JSON.stringify(clipped));
    await shoot(page, 'after-orders-page2-selected-390.png');
    await context.close();
  }

  // ---------- Orders: rỗng + lỗi ----------
  for (const [mode, name] of [['empty', 'after-orders-empty'], ['error', 'after-orders-error']]) {
    for (const width of [2560, 1280]) {
      const context = await makeContext(browser, { width });
      const page = await context.newPage();
      await routeFixture(page, { ordersMode: mode });
      await page.goto(`${origin}/ops/orders`);
      await page.waitForFunction((m) => m === 'empty'
        ? document.body.innerText.includes('Không có đơn nào')
        : document.body.innerText.includes('Không tải được đơn hàng'), mode, { timeout: 15000 });
      await shoot(page, `${name}-${width}.png`);
      await context.close();
    }
  }

  // ---------- OrderDetail ----------
  for (const width of [2560, 1280]) {
    const context = await makeContext(browser, { width });
    const page = await context.newPage();
    await routeFixture(page, {});
    await page.goto(`${origin}/ops/orders/21`);
    await page.waitForSelector('.od-page .ops-page-head', { timeout: 15000 });
    await shoot(page, `after-order-detail-${width}.png`);
    await context.close();
  }

  // ---------- Login (không token) ----------
  for (const width of [2560, 1280]) {
    const context = await browser.newContext({ viewport: { width, height: 1080 } });
    const page = await context.newPage();
    await page.goto(`${origin}/threadropadmin`);
    await page.getByRole('button', { name: 'Đăng nhập quản trị' }).waitFor({ timeout: 15000 });
    await shoot(page, `after-login-${width}.png`);
    await context.close();
  }
} finally {
  await browser.close();
}
console.log(JSON.stringify({ count: saved.length, saved }, null, 2));
