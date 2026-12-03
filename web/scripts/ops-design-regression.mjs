/**
 * Regression hành vi cho nền design system Ops (task t_75bec19e, review vòng 1).
 *
 * Chạy trên bản dev thật của worktree (mặc định http://localhost:5299), dùng fixture
 * API — KHÔNG đăng nhập DB thật, KHÔNG ghi dữ liệu.
 *
 *   STORE_ORIGIN=http://localhost:5299 node scripts/ops-design-regression.mjs
 *
 * Phủ đúng 5 lỗi review vòng 1:
 *   1. Table: header sticky khi CUỘN THẬT (cả chế độ wrapper tự cuộn qua maxHeight,
 *      lẫn chế độ mặc định ăn theo scroll ancestor của trang).
 *   2. Toast: 2 toast xếp chồng không đè nhau, dismiss độc lập, mobile 390px.
 *   3. Input: trạng thái invalid/disabled thực sự được vẽ trên wrapper.
 *   4. Select trong Modal portal đúng token control 34px như Input cạnh nó.
 *   5. Sidebar rail ở 390px: không lộ chữ bị cắt, không tràn ngang, mở rail vẫn đủ nhãn.
 */
import { mkdir } from 'node:fs/promises';
import { launchChromium, expectFixtureResponse, browserDiagnosticsSnapshot } from '../tests/playwright-browser.mjs';

const origin = process.env.STORE_ORIGIN || 'http://localhost:5299';
const shots = process.env.OPS_SHOTS;
const results = [];
const problems = [];

function check(name, ok, detail = '') {
  results.push({ name, ok: !!ok, detail });
  if (!ok) problems.push(`${name}${detail ? ` — ${detail}` : ''}`);
}

/* Fixture API tối thiểu để shell Ops dựng được. */
async function apiFixture(route) {
  const req = route.request();
  const path = new URL(req.url()).pathname;
  if (path === '/api/auth/me') return route.fulfill({ json: { id: 1, name: 'Nhân viên QA', role: 'Admin' } });
  if (path === '/api/admin/meta') return route.fulfill({ json: { orders: 45, exceptions: 2, inbox: 3, suppliers: [] } });
  if (path === '/api/admin/orders') {
    return route.fulfill({
      json: {
        items: Array.from({ length: 20 }, (_, i) => ({
          id: i + 1, code: `TR-${1045 - i}`, name: `Khách ${i + 1}`, email: `qa${i + 1}@example.test`,
          status: 'Shipped', total: 39.5, placedAt: '2026-11-29T03:30:00Z', channel: 'web', supplier: 'Printful',
          lines: [], checks: [], allowed: [],
        })),
        total: 45, page: 1, pageSize: 20,
        counts: { NeedReview: 12, SentToSupplier: 11, Shipped: 11, Pending: 11 }, approvable: 12,
        updatedAt: '2026-11-30T12:00:00Z',
      },
    });
  }
  expectFixtureResponse(req, 404);
  return route.fulfill({ status: 404, json: { title: 'Fixture empty' } });
}

async function newPage(browser, width, height = 1000) {
  const context = await browser.newContext({ viewport: { width, height } });
  await context.addInitScript((o) => {
    if (location.origin === o) localStorage.setItem('tr_token', 'isolated-ui-fixture');
  }, new URL(origin).origin);
  await context.route('**/api/**', apiFixture);
  const page = await context.newPage();
  return { context, page };
}

/* Harness: mount primitive production vào một khung .ops-portal, dựng bằng chính
   module nguồn của Vite (không copy code, không mock component). */
const harness = String.raw`(async () => {
  const reactModule = await import('/node_modules/.vite/deps/react.js');
  const React = reactModule.default ?? reactModule;
  const domModule = await import('/node_modules/.vite/deps/react-dom_client.js');
  const createRoot = domModule.createRoot ?? domModule.default.createRoot;
  const U = await import('/src/ops/ui.tsx');
  const N = await import('/src/ops/notifications.tsx');
  const h = React.createElement;

  document.getElementById('root').style.display = 'none';
  const mount = document.createElement('div');
  mount.id = 'qa-root';
  mount.className = 'ops-portal';
  mount.style.cssText = 'padding:24px;background:white;min-height:100vh';
  document.body.append(mount);

  function Demo() {
    const [modal, setModal] = React.useState(false);
    const [select, setSelect] = React.useState('a');
    const stack = U.useToastStack();
    const rows = Array.from({ length: 40 }, (_, i) => i);
    const head = h('thead', null, h('tr', null,
      h(U.TablePick, { header: true, checked: false, label: 'Chọn tất cả', onCheckedChange: () => {} }),
      h('th', null, 'Mã đơn'), h('th', null, 'Trạng thái')));
    const body = h('tbody', null, ...rows.map((i) => h(U.TableRow, { key: i, selected: i === 0 },
      h(U.TablePick, { checked: i === 0, label: 'Dòng ' + i, onCheckedChange: () => {} }),
      h('td', null, 'Fixture ' + i), h('td', null, h(U.Badge, { tone: 'ok' }, 'Sẵn sàng')))));

    return h(React.Fragment, null,
      h('h1', { style: { font: '600 20px/1.2 Inter, sans-serif' } }, 'Primitive QA harness'),

      // 1a. Table mặc định: wrapper tự cuộn có giới hạn, header dính theo wrapper.
      h('div', { id: 'bounded-default', style: { marginBottom: 24 } },
        h(U.Table, { 'aria-label': 'Bảng mặc định' }, head, body)),
      // 1b. Table maxHeight="none": tắt vùng cuộn, để khung cuộn của trang lo.
      h('div', { id: 'ancestor-scroll', style: { height: '240px', overflow: 'auto', border: '1px solid #ddd', marginBottom: 24 } },
        h(U.Table, { 'aria-label': 'Bảng theo ancestor', maxHeight: 'none' }, head, body)),
      // 1c. Table maxHeight số: vùng cuộn do consumer chọn chiều cao.
      h('div', { style: { marginBottom: 24 } },
        h(U.Table, { 'aria-label': 'Bảng theo maxHeight', maxHeight: 200 }, head, body)),

      // 3. Input states
      h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 12, marginBottom: 16 } },
        h(U.Input, { 'aria-label': 'QA normal', placeholder: 'Bình thường' }),
        h(U.Input, { 'aria-label': 'QA invalid', placeholder: 'Sai dữ liệu', invalid: true }),
        h(U.Input, { 'aria-label': 'QA disabled', placeholder: 'Khoá', disabled: true })),

      // 4. Modal + Select (portal)
      h('div', { id: 'page-select', style: { display: 'flex', gap: 12, alignItems: 'center', margin: '16px 0' } },
        h(U.Input, { 'aria-label': 'QA page input', placeholder: 'Ô nhập trang' }),
        h(U.Select, {
          value: select, onChange: setSelect, 'aria-label': 'QA page select',
          options: [{ value: 'a', label: 'Alpha' }, { value: 'b', label: 'Beta' }],
        })),
      h(U.Button, { id: 'open-modal', onClick: () => setModal(true) }, 'Mở modal'),
      modal && h(U.Modal, {
        title: 'Modal QA', onClose: () => setModal(false),
        footer: h(U.Button, { variant: 'primary' }, 'Xong'),
      },
        h(U.Input, { 'aria-label': 'QA modal input', placeholder: 'Ô nhập' }),
        h(U.Select, {
          value: select, onChange: setSelect, 'aria-label': 'QA modal select',
          options: [{ value: 'a', label: 'Alpha' }, { value: 'b', label: 'Beta' }],
        })),

      // 2. Toast stack
      h('div', { style: { display: 'flex', gap: 12, marginTop: 16 } },
        h(U.Button, {
          id: 'push-two',
          onClick: () => { stack.push('Toast thứ nhất vẫn phải đọc được'); stack.push('Toast thứ hai không được đè lên', 'warn'); },
        }, 'Bắn 2 toast')),
      stack.view);
  }

  const root = createRoot(mount);
  root.render(h(N.OpsNotifications, null, h(Demo)));
  window.__qaRoot = root;
  return { mounted: !!document.getElementById('qa-root'), buttons: document.querySelectorAll('#qa-root button').length };
})()`;

const headerTop = (page, label) => page.locator(`.ops-table[aria-label="${label}"] thead th`).first().boundingBox();

const browser = await launchChromium();
try {
  /* ---------------- A. Sidebar rail hẹp 390px (lỗi 5) ---------------- */
  {
    const { context, page } = await newPage(browser, 390, 844);
    try {
      await page.goto(`${origin}/ops/orders`);
      await page.locator('.ops-app').waitFor({ timeout: 20000 });

      const rail = await page.evaluate(() => {
        const nav = document.querySelector('.side-nav');
        const label = document.querySelector('.side-nav .nav-label');
        const brand = document.querySelector('.brand-copy');
        const group = document.querySelector('.nav-group-label');
        const visible = (el) => {
          if (!el) return false;
          const s = getComputedStyle(el);
          return s.display !== 'none' && s.visibility !== 'hidden' && Number(s.opacity) > 0.01 && el.getClientRects().length > 0;
        };
        return {
          navClientWidth: nav?.clientWidth ?? 0,
          navScrollWidth: nav?.scrollWidth ?? 0,
          labelVisible: visible(label),
          brandVisible: visible(brand),
          groupVisible: visible(group),
          docOverflow: document.documentElement.scrollWidth > innerWidth,
          gridColumns: getComputedStyle(document.querySelector('.ops-app')).gridTemplateColumns,
        };
      });
      check('390px: rail không tràn ngang nội bộ', rail.navScrollWidth <= rail.navClientWidth + 1, JSON.stringify(rail));
      check('390px: không lộ nhãn menu bị cắt', !rail.labelVisible && !rail.brandVisible && !rail.groupVisible, JSON.stringify(rail));
      check('390px: trang không tràn ngang', !rail.docOverflow, JSON.stringify(rail));

      // Bung rail bằng focus/hover → nhãn hiện lại, mục nav vẫn bấm được.
      await page.locator('.side').hover();
      await page.waitForTimeout(300);
      const expanded = await page.evaluate(() => {
        const label = document.querySelector('.side-nav .nav-label');
        const active = document.querySelector('.side-nav a.on');
        return {
          labelVisible: !!label && label.getClientRects().length > 0 && Number(getComputedStyle(label).opacity) > 0.01,
          activeVisible: !!active && active.getClientRects().length > 0,
        };
      });
      check('390px: hover mở rail thì nhãn hiện', expanded.labelVisible, JSON.stringify(expanded));
      check('390px: mục đang chọn vẫn bấm được', expanded.activeVisible, JSON.stringify(expanded));

      await page.locator('.side-nav a', { hasText: 'Vận đơn' }).first().click({ timeout: 5000 }).catch(() => {});
      await page.waitForTimeout(400);
      check('390px: điều hướng trong rail hoạt động', page.url().includes('/ops/shipments'), page.url());

      if (shots) {
        await mkdir(shots, { recursive: true });
        await page.screenshot({ path: `${shots}/regression-390-rail.png`, fullPage: false });
      }
    } finally {
      await context.close();
    }
  }

  /* ---------------- B. Harness primitive 1280px ---------------- */
  {
    const { context, page } = await newPage(browser, 1280, 1000);
    try {
      await page.goto(`${origin}/threadropadmin`);
      await page.waitForLoadState('domcontentloaded');
      const harnessResult = await page.evaluate(harness);
      if (!harnessResult || !harnessResult.mounted) {
        throw new Error(`Harness không mount được: ${JSON.stringify(harnessResult)}`);
      }
      try {
        await page.locator('#qa-root h1').waitFor({ timeout: 15000 });
      } catch (error) {
        const qa = await page.evaluate(() => ({
          html: document.getElementById('qa-root')?.innerHTML.slice(0, 1200) ?? null,
          errors: (window.__qaErrors || []).slice(0, 3),
        }));
        throw new Error(`Harness không render: ${error.message} :: ${JSON.stringify(qa)}`);
      }
      await page.waitForTimeout(300);

      /* 1a. Table mặc định: wrapper tự cuộn có giới hạn chiều cao; header dính theo nó. */
      const defaultWrap = await page.evaluate(() => {
        const table = document.querySelector('.ops-table[aria-label="Bảng mặc định"]');
        const wrap = table.closest('.ops-table-wrap');
        return {
          overflow: getComputedStyle(wrap).overflowY,
          dataScroll: wrap.dataset.scroll,
          wrapHeight: wrap.clientHeight,
          wrapScrollHeight: wrap.scrollHeight,
          maxHeight: getComputedStyle(wrap).maxHeight,
        };
      });
      check(
        'Table mặc định: wrapper cuộn có giới hạn (không cao bằng bảng)',
        defaultWrap.overflow === 'auto' && defaultWrap.dataScroll === 'container'
          && defaultWrap.maxHeight !== 'none' && defaultWrap.wrapScrollHeight > defaultWrap.wrapHeight,
        JSON.stringify(defaultWrap),
      );

      const before1 = await headerTop(page, 'Bảng mặc định');
      await page.locator('.ops-table[aria-label="Bảng mặc định"]').evaluate((el) => {
        el.closest('.ops-table-wrap').scrollTop = 400;
      });
      await page.waitForTimeout(150);
      const after1 = await headerTop(page, 'Bảng mặc định');
      const scrolled1 = await page.locator('.ops-table[aria-label="Bảng mặc định"]').evaluate((el) => el.closest('.ops-table-wrap').scrollTop);
      check(
        'Table mặc định: header dính khi cuộn wrapper thật',
        scrolled1 > 300 && Math.abs(after1.y - before1.y) < 2,
        JSON.stringify({ beforeY: before1.y, afterY: after1.y, scrolled1 }),
      );

      /* 1b. maxHeight="none": wrapper không cuộn, header ăn theo khung cuộn của trang. */
      const unbounded = await page.evaluate(() => {
        const wrap = document.querySelector('.ops-table[aria-label="Bảng theo ancestor"]').closest('.ops-table-wrap');
        return { overflow: getComputedStyle(wrap).overflowY, dataScroll: wrap.dataset.scroll };
      });
      check('Table maxHeight="none": wrapper không tạo vùng cuộn',
        unbounded.overflow === 'visible' && unbounded.dataScroll === 'none', JSON.stringify(unbounded));

      const beforeAnc = await headerTop(page, 'Bảng theo ancestor');
      await page.locator('#ancestor-scroll').evaluate((el) => { el.scrollTop = 400; });
      await page.waitForTimeout(150);
      const afterAnc = await headerTop(page, 'Bảng theo ancestor');
      const scrolledAnc = await page.locator('#ancestor-scroll').evaluate((el) => el.scrollTop);
      check(
        'Table maxHeight="none": header dính khi cuộn khung cha thật',
        scrolledAnc > 300 && Math.abs(afterAnc.y - beforeAnc.y) < 2,
        JSON.stringify({ beforeY: beforeAnc.y, afterY: afterAnc.y, scrolledAnc }),
      );

      /* 1c. maxHeight số: consumer chọn chiều cao vùng cuộn. */
      const boundedWrap = await page.evaluate(() => {
        const table = document.querySelector('.ops-table[aria-label="Bảng theo maxHeight"]');
        const wrap = table.closest('.ops-table-wrap');
        return {
          overflow: getComputedStyle(wrap).overflowY,
          dataScroll: wrap.dataset.scroll,
          wrapHeight: wrap.clientHeight,
          wrapScrollHeight: wrap.scrollHeight,
          tableHeight: table.getBoundingClientRect().height,
        };
      });
      check(
        'Table maxHeight số: wrapper cuộn đúng chiều cao consumer đặt',
        boundedWrap.overflow === 'auto' && boundedWrap.dataScroll === 'container'
          && boundedWrap.wrapHeight <= 202 && boundedWrap.wrapScrollHeight > boundedWrap.wrapHeight,
        JSON.stringify(boundedWrap),
      );

      const before2 = await headerTop(page, 'Bảng theo maxHeight');
      await page.locator('.ops-table[aria-label="Bảng theo maxHeight"]').evaluate((el) => {
        el.closest('.ops-table-wrap').scrollTop = 400;
      });
      await page.waitForTimeout(150);
      const after2 = await headerTop(page, 'Bảng theo maxHeight');
      const scrolled2 = await page.locator('.ops-table[aria-label="Bảng theo maxHeight"]').evaluate((el) => el.closest('.ops-table-wrap').scrollTop);
      check(
        'Table maxHeight số: header dính khi cuộn wrapper thật',
        scrolled2 > 300 && Math.abs(after2.y - before2.y) < 2,
        JSON.stringify({ beforeY: before2.y, afterY: after2.y, scrolled2 }),
      );

      /* 3. Input states: đo trên wrapper (label) — nơi vẽ khung. */
      const inputStates = await page.evaluate(() => {
        const pick = (label) => {
          const input = document.querySelector(`[aria-label="${label}"]`);
          const wrap = input?.parentElement;
          const s = wrap ? getComputedStyle(wrap) : null;
          return {
            wrapTag: wrap?.tagName,
            dataState: wrap?.dataset.state ?? null,
            border: s?.borderTopColor ?? null,
            background: s?.backgroundColor ?? null,
            cursor: s?.cursor ?? null,
            inputDisabled: !!input?.disabled,
            inputInvalid: input?.getAttribute('aria-invalid') ?? null,
          };
        };
        return { normal: pick('QA normal'), invalid: pick('QA invalid'), disabled: pick('QA disabled') };
      });
      check('Input: invalid khác viền/nền normal', inputStates.invalid.border !== inputStates.normal.border
        && inputStates.invalid.background !== inputStates.normal.background, JSON.stringify(inputStates));
      check('Input: disabled khác nền normal + cursor not-allowed', inputStates.disabled.background !== inputStates.normal.background
        && inputStates.disabled.cursor === 'not-allowed', JSON.stringify(inputStates));
      check('Input: state gốc vẫn ở <input> (ARIA + native disabled)', inputStates.invalid.inputInvalid === 'true'
        && inputStates.disabled.inputDisabled === true, JSON.stringify(inputStates));

      // invalid focus: viền/halo đỏ, không dùng halo teal của trạng thái thường.
      await page.locator('[aria-label="QA invalid"]').focus();
      await page.waitForTimeout(320); // chờ hết transition border-color 150ms
      const invalidFocus = await page.locator('[aria-label="QA invalid"]').evaluate((el) => {
        const s = getComputedStyle(el.parentElement);
        return { border: s.borderTopColor, shadow: s.boxShadow };
      });
      check('Input invalid: focus hiển thị viền lỗi',
        invalidFocus.border === 'rgb(185, 28, 28)' && /rgba\(185, 28, 28/.test(invalidFocus.shadow)
        && !/63, 191, 156/.test(invalidFocus.shadow), JSON.stringify(invalidFocus));

      /* 4. Select trong Modal portal cùng token 34px với Input. */
      await page.locator('#open-modal').click();
      await page.locator('.ops-dialog').waitFor({ timeout: 5000 });
      await page.waitForTimeout(250);
      const modalControl = await page.evaluate(() => {
        const select = document.querySelector('[aria-label="QA modal select"]');
        const input = document.querySelector('[aria-label="QA modal input"]');
        return {
          selectInDialog: !!select?.closest('.ops-dialog'),
          selectHeight: getComputedStyle(select).height,
          selectRadius: getComputedStyle(select).borderTopLeftRadius,
          inputHeight: getComputedStyle(input.parentElement).height,
          inputRadius: getComputedStyle(input.parentElement).borderTopLeftRadius,
        };
      });
      check('Select trong Modal cùng chiều cao token với Input',
        modalControl.selectHeight === modalControl.inputHeight && modalControl.selectHeight === '34px',
        JSON.stringify(modalControl));
      check('Select trong Modal cùng bo góc với Input',
        modalControl.selectRadius === modalControl.inputRadius && modalControl.selectRadius === '8px',
        JSON.stringify(modalControl));

      // Select ngoài modal (trong .ops-app) vẫn cùng token, không bị rule portal kéo lệch.
      const pageControl = await page.evaluate(() => {
        const select = document.querySelector('[aria-label="QA page select"]');
        const input = document.querySelector('[aria-label="QA page input"]');
        return {
          scope: select?.closest('.ops-app') ? 'ops-app' : (select?.closest('.ops-portal') ? 'ops-portal' : 'other'),
          selectHeight: getComputedStyle(select).height,
          inputHeight: getComputedStyle(input.parentElement).height,
          selectRadius: getComputedStyle(select).borderTopLeftRadius,
        };
      });
      check('Select ngoài modal cùng token với Input',
        pageControl.selectHeight === pageControl.inputHeight && pageControl.selectHeight === '34px'
          && pageControl.selectRadius === '8px',
        JSON.stringify(pageControl));

      await page.getByLabel('QA modal select', { exact: true }).click();
      await page.getByRole('option', { name: 'Beta', exact: true }).click();
      check('Select trong Modal chọn được option',
        (await page.getByLabel('QA modal select', { exact: true }).innerText()).includes('Beta'));
      await page.keyboard.press('Escape');
      await page.locator('.ops-dialog').waitFor({ state: 'detached', timeout: 5000 }).catch(() => {});

      /* 2. Toast stack: 2 toast, không đè, dismiss độc lập. */
      await page.locator('#push-two').click();
      await page.waitForTimeout(450);
      const toasts = await page.evaluate(() => [...document.querySelectorAll('.ops-toast')].map((el) => {
        const s = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        return { text: el.innerText.trim(), position: s.position, top: r.top, bottom: r.bottom, width: r.width };
      }));
      const overlap = toasts.length === 2
        && Math.max(toasts[0].top, toasts[1].top) < Math.min(toasts[0].bottom, toasts[1].bottom);
      check('Toast: 2 thông báo cùng hiện', toasts.length === 2, JSON.stringify(toasts));
      check('Toast: item không tự position fixed', toasts.every((t) => t.position === 'static'), JSON.stringify(toasts));
      check('Toast: 2 thông báo không đè nhau', toasts.length === 2 && !overlap, JSON.stringify(toasts));
      check('Toast: cả 2 nội dung đọc được', toasts.every((t) => t.text.length > 0) && toasts[0].text !== toasts[1].text, JSON.stringify(toasts.map((t) => t.text)));

      if (shots) {
        await mkdir(shots, { recursive: true });
        await page.screenshot({ path: `${shots}/regression-toasts-1280.png` });
      }

      await page.locator('.ops-toast-close').first().click();
      await page.waitForTimeout(200);
      const remaining = await page.evaluate(() => [...document.querySelectorAll('.ops-toast')].map((el) => el.innerText.trim()));
      check('Toast: dismiss độc lập, toast còn lại giữ nguyên',
        remaining.length === 1 && remaining[0].includes('thứ hai'), JSON.stringify(remaining));

      // Mobile: stack vẫn xếp dọc, không tràn.
      await page.setViewportSize({ width: 390, height: 844 });
      await page.waitForTimeout(200);
      const mobile = await page.evaluate(() => {
        const stack = document.querySelector('.ops-toast-stack');
        const el = document.querySelector('.ops-toast');
        const r = el.getBoundingClientRect();
        return { left: r.left, right: r.right, width: innerWidth, stackWidth: stack.clientWidth, docOverflow: document.documentElement.scrollWidth > innerWidth };
      });
      check('Toast mobile 390px: vừa khung, không tràn ngang',
        mobile.left >= 0 && mobile.right <= mobile.width + 0.5 && !mobile.docOverflow, JSON.stringify(mobile));

      if (shots) {
        await page.screenshot({ path: `${shots}/regression-toasts-390.png` });
        await page.setViewportSize({ width: 1280, height: 1000 });
        await page.waitForTimeout(150);
        await page.screenshot({ path: `${shots}/regression-gallery-1280.png`, fullPage: true });
      }

      const diag = browserDiagnosticsSnapshot();
      const unexpectedConsole = diag.unexpectedConsoleErrors.filter((e) => !(e.resourceUrl || '').endsWith('/api/auth/me'));
      check('Không có pageError', diag.pageErrors.length === 0, JSON.stringify(diag.pageErrors.slice(0, 3)));
      check('Không có console error lạ', unexpectedConsole.length === 0, JSON.stringify(unexpectedConsole.slice(0, 3)));
    } finally {
      await context.close();
    }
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
