import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { launchChromium, assertBrowserDiagnostics, expectFixtureResponse } from './playwright-browser.mjs';
const origin = process.env.STORE_ORIGIN || 'http://localhost:5180';
after(() => assertBrowserDiagnostics());
export async function setup(browser, state = { inboxTotal: 65 }) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 1000 } });
  await context.addInitScript(o => { if (location.origin === o) localStorage.setItem('tr_token', 'remaining-fixture-only'); }, new URL(origin).origin);
  const page = await context.newPage();
  const calls = [];
  await page.route('**/api/**', async route => {
    const req = route.request(), url = new URL(req.url());
    calls.push({ path: url.pathname, query: url.search, method: req.method(), body: req.postDataJSON() });
    let json = [];
    if (url.pathname === '/api/auth/me') json = { id: 1, name: 'QA', role: 'Admin' };
    if (url.pathname === '/api/admin/meta') json = { orders: 0, exceptions: 0, inbox: 0, suppliers: [] };
    if (url.pathname === '/api/admin/products') json = Array.from({ length: 65 }, (_, i) => ({ id: i+1, name: `Sản phẩm ${i+1}`, slug: `qa-${i+1}`, type: 'Tee', collection: 'QA', isVisible: true, isNew: false, variants: 1, printable: 1, priceFrom: 25 }));
    if (url.pathname === '/api/admin/inbox') {
      const offset = Number(url.searchParams.get('offset') || 0), limit = Number(url.searchParams.get('limit') || 50);
      json = { items: Array.from({ length: Math.max(0, Math.min(limit, state.inboxTotal-offset)) }, (_, i) => ({ id: offset+i+1, customerName: `Khách ${offset+i+1}`, status: 'NeedsHuman', unreadForStaff: 1, lastMessageAt: '2026-12-01T10:00:00Z' })), total: state.inboxTotal, offset, limit, hasMore: offset+limit<state.inboxTotal, counts: { human: state.inboxTotal, bot: 0, closed: 0, botHandledToday: 0, ...state.inboxCounts } };
    }
    if (/^\/api\/admin\/inbox\/\d+$/.test(url.pathname)) json = { id: Number(url.pathname.split('/').at(-1)), customerName: 'QA', status: 'NeedsHuman', ordersCount: 0, messages: [] };
    if (url.pathname === '/api/admin/suppliers') json = Array.from({ length: 65 }, (_, i) => ({ id: i+1, name: `Xưởng ${i+1}`, code: `SUP${i+1}`, integration: 'Api', productionDays: 4, isActive: true, mappings: 0 }));
    if (url.pathname === '/api/admin/mappings') json = [];
    if (url.pathname === '/api/admin/shipments') json = { items: Array.from({ length: 65 }, (_, i) => ({ id: i+1, code: `TR-${i+1}`, customerName: 'QA', email: 'qa@example.test', shipmentStatus: 'Shipped', addedAt: '2026-12-01T10:00:00Z' })), counts: { all: 65, processing: 0, shipped: 65, delivered: 0 } };
    if (url.pathname === '/api/admin/settings') json = { shopName: 'Threadrop', statusLabelsJson: '{}', stateTaxJson: '{}', updatedAt: '2026-12-01T10:00:00Z' };
    if (url.pathname === '/api/admin/dashboard') json = { days: 7, closedAt: '2026-12-01T10:00:00Z', from: '2026-11-25T10:00:00Z', kpi: { orders: 10, ordersPrev: 8, revenue: 250, revenuePrev: 200, exceptionRate: 0, openExceptions: 0, aiDecided: 0, late: 0, unread: 0, needHuman: 0 }, statusCounts: [], exceptionsByType: [], lateBySupplier: Array.from({ length: 25 }, (_,i) => ({ supplier: `Xưởng ${i+1}`, inProduction: 10, late: 0, lateRate: 0 })), byDay: [], support: { topIntents: [] } };
    if (url.pathname === '/api/admin/users') json = Array.from({ length: 25 }, (_,i) => ({ id: i+1, name: `qa-${i+1}`, email: 'qa@example.test', role: 'Listing', isActive: true, createdAt: '2026-12-01T10:00:00Z' }));
    if (url.pathname === '/api/admin/collections') json = Array.from({ length: 25 }, (_, i) => ({ id: i+1, name: `Bộ sưu tập ${i+1}`, slug: `qa-${i+1}`, isVisible: true, showOnHome: true, sort: i, productIds: [] }));
    if (url.pathname === '/api/admin/exceptions') json = Array.from({ length: 65 }, (_,i) => ({ id: i+1, orderId: i+1, orderCode: `TR-${i+1}`, code: 'CUSTOMER_REQUEST', status: 'Open', dueAt: '2026-12-10T10:00:00Z', createdAt: '2026-12-01T10:00:00Z', detail: 'needle', summary: 'needle', source: 'Staff' }));
    if (/^\/api\/admin\/exceptions\/\d+$/.test(url.pathname)) json = { id: 1, code: 'CUSTOMER_REQUEST', status: 'Open', detail: 'needle', dueAt: '2026-12-10T10:00:00Z', createdAt: '2026-12-01T10:00:00Z', order: { id: 1, code: 'TR-1', name: 'QA', total: 25, editableUntil: '2026-12-10T10:00:00Z' }, line: { id: 1, productName: 'QA', sku: 'QA', color: 'Black', size: 'M', qty: 1 }, proposals: [], history: [], sameGroup: 0 };
    if (/^\/api\/admin\/products\/\d+$/.test(url.pathname)) json = { id: 1, name: 'Sản phẩm kiểm thử biến thể', slug: 'qa', type: 'Tee', collection: '', description: '', story: '', aesthetic: 'Minimal', tags: [], isNew: false, isVisible: false, optionsJson: JSON.stringify([{ name: 'Màu', hasImages: true, values: Array.from({ length: 25 }, (_,i) => `Màu ${i+1}`) }, { name: 'Size', values: ['M'] }]), images: [], variants: Array.from({ length: 25 }, (_,i) => ({ id: i+1, blankId: 1, color: `Màu ${i+1}`, colorHex: '#111111', size: 'M', ageGroup: 'Adult', sku: `QA-${i+1}`, price: 25, printable: true })), artworks: [], collectionIds: [] };
    await route.fulfill({ json });
  });
  return { context, page, calls };
}
test('Ops wide layout: all routed containers fill the main area without overflow', { timeout: 240000 }, async () => {
  const browser = await launchChromium();
  const results = [];
  const dir = process.env.OPS_WIDE_ARTIFACTS_DIR;
  const screenshotPages = new Set(['orders', 'inbox', 'reports', 'products']);
  const pages = [
    ['orders', '.page'], ['orders/21', '.page'], ['shipments', '.page'],
    ['inbox', '.inbox-page'], ['products', '.page'], ['products/new', '.pe-wrap'],
    ['products/1', '.pe-wrap'], ['suppliers', '.page'], ['reports', '.reports-content'],
    ['settings', '.page'], ['storefront', '.page'],
    ['storefront?tab=collections', '.page'], ['exceptions', '.ex-shell'],
  ];
  try {
    const { page } = await setup(browser);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.route('**/api/admin/orders**', async route => {
      const path = new URL(route.request().url()).pathname;
      if (path === '/api/admin/orders/21') return route.fulfill({ json: {
        id: 21, code: 'TR-21', email: 'qa@example.test', firstName: 'Khách', lastName: 'fixture',
        address1: '123 Test Street', city: 'Portland', state: 'OR', zip: '97201', country: 'US',
        addressVerified: true, shippingMethod: 'Standard', subtotal: 39.5, discount: 0,
        shippingFee: 0, tax: 0, total: 39.5, status: 'NeedReview', channel: 'web',
        placedAt: '2026-11-29T03:30:00Z', editableUntil: '2027-01-01T00:00:00Z',
        editable: true, locked: false, allowed: [], lines: [], exceptions: [], audit: [], emails: [],
      } });
      if (path !== '/api/admin/orders') return route.fallback();
      return route.fulfill({ json: {
        items: Array.from({ length: 20 }, (_, i) => ({
          id: i + 1, code: `TR-${i + 1}`, name: `Khách kiểm thử ${i + 1}`, email: 'qa@example.test',
          status: 'NeedReview', total: 39.5, placedAt: '2026-11-29T03:30:00Z', channel: 'web',
          shippingMethod: 'Standard', staffNote: 'Giao giờ hành chính', lines: [], checks: [], allowed: [],
        })), total: 20, page: 1, pageSize: 20, counts: { NeedReview: 20 }, approvable: 20,
        updatedAt: '2026-11-30T12:00:00Z',
      } });
    });
    if (dir) await mkdir(dir, { recursive: true });
    for (const width of [1280, 1600, 1800, 1920, 2200, 2400, 2560]) for (const [path, selector] of pages) {
      const height = width === 1280 ? 800 : 1440;
      await page.setViewportSize({ width, height });
      await page.goto(`${origin}/ops/${path}`);
      await page.waitForLoadState('networkidle');
      await page.evaluate(() => document.fonts.ready);
      await page.locator(`${selector} .ops-page-head h1, .ops-page-head h1`).first().waitFor();
      const geometry = await page.evaluate(selector => {
        const container = document.querySelector(selector), main = document.querySelector('.main');
        const r = container.getBoundingClientRect(), m = main.getBoundingClientRect();
        const inset = container.matches('.inbox-page') ? container.querySelector('.inbox-workspace') : container;
        const s = getComputedStyle(inset), header = document.querySelector('.ops-page-head').getBoundingClientRect();
        return {
          containerWidth: r.width, left: r.left, mainWidth: m.width, mainLeft: m.left,
          pageWidth: document.querySelector('.page')?.getBoundingClientRect().width ?? null,
          padLeft: s.paddingLeft, padRight: s.paddingRight,
          marginLeft: s.marginLeft, marginRight: s.marginRight,
          headerWidth: header.width, headerLeft: header.left,
          scrollWidth: document.documentElement.scrollWidth, viewport: innerWidth,
          boundary: !!document.querySelector('.ops-load-page[role=alert]'),
        };
      }, selector);
      results.push({ width, path, selector, ...geometry });
      if (dir && screenshotPages.has(path) && [1280, 2560].includes(width)) {
        await page.screenshot({ path: `${dir}/${path}-${width}x${height}-fixture.png`, animations: 'disabled' });
      }
    }
    if (dir) await writeFile(`${dir}/geometry.json`, JSON.stringify(results, null, 2));
    if (process.env.OPS_WIDE_BASELINE) {
      const before = JSON.parse(await readFile(process.env.OPS_WIDE_BASELINE, 'utf8'));
      assert.deepEqual(results.filter(x => x.width <= 1600), before.filter(x => x.width <= 1600), 'normal-width geometry must remain unchanged');
    }
    for (const g of results) {
      const label = `${g.path} at ${g.width}`;
      assert.equal(g.boundary, false, `${label}: routed content rendered`);
      assert(g.scrollWidth <= g.viewport, `${label}: no horizontal document scroll`);
      if (g.width >= 1800) {
        assert.equal(g.containerWidth, g.mainWidth, `${label}: use full main width`);
        assert.equal(g.left, g.mainLeft, `${label}: no empty centering gutter`);
        if (g.width === 2560) assert((g.pageWidth ?? g.containerWidth) >= 2100, `${label}: content must be at least 2100px, got ${g.pageWidth ?? g.containerWidth}`);
        if (g.selector !== '.ex-shell') {
          assert.equal(g.selector === '.inbox-page' ? g.marginLeft : g.padLeft, '32px', `${label}: left content inset`);
          assert.equal(g.selector === '.inbox-page' ? g.marginRight : g.padRight, '32px', `${label}: right content inset`);
        }
      }
    }
    console.info('Ops width verification:', JSON.stringify({
      routes: pages.length, measurements: results.length,
      widths: [...new Set(results.map(g => g.width))],
      normalGeometryCompared: Boolean(process.env.OPS_WIDE_BASELINE),
      wide: results.filter(g => g.width === 2560).map(g => ({
        path: g.path, selector: g.selector, width: g.pageWidth ?? g.containerWidth,
        left: g.left, scrollWidth: g.scrollWidth, viewport: g.viewport,
      })),
    }));
  } finally { await browser.close(); }
});
for (const [path, title] of [['storefront?tab=collections', 'Giao diện cửa hàng'], ['settings?tab=users', 'Cài đặt hệ thống'], ['reports?days=14', 'Báo cáo'], ['products/new', 'Sản phẩm mới'], ['products/1', 'Sản phẩm kiểm thử biến thể']]) test(`Remaining page primitives: ${path}`, { timeout: 15000 }, async () => {
  const browser = await launchChromium();
  try {
    const { page } = await setup(browser);
    await page.goto(`${origin}/ops/${path}`);
    await page.locator('.ops-page-head h1').filter({ hasText: title }).waitFor({ timeout: 5000 });
    if (path !== 'products/new') {
      await page.getByLabel('Số dòng mỗi trang').waitFor();
      assert.equal(await page.locator('tbody > tr').count(), 20);
    }
  } finally { for (const context of browser.contexts()) for (const page of context.pages()) await page.waitForLoadState('networkidle').catch(() => {}); await browser.close(); }
});
test('R6 Inbox: font-ready labels and count glyphs stay visible through keyboard navigation', { timeout: 60000 }, async () => {
  const browser = await launchChromium();
  const results = [];
  const dir = `../_shots/ops-redesign/inbox-r6/${process.env.OPS_R6_PHASE || 'green'}`;
  try {
    const state = { inboxTotal: 65, inboxCounts: { human: 1, bot: 233, closed: 10 } };
    const { page } = await setup(browser, state);
    if (process.env.OPS_R6_SHOTS) await mkdir(dir, { recursive: true });
    for (const width of [1280, 2560, 390]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 1100 });
      for (const [scenario, counts] of Object.entries({ live: { human: 1, bot: 233, closed: 10 }, increased: { human: 11111, bot: 233333, closed: 10000 } })) {
        state.inboxCounts = counts;
        await page.goto(`${origin}/ops/inbox`);
        const tabs = page.getByRole('tablist', { name: 'Trạng thái hội thoại' });
        await tabs.getByRole('tab', { name: `Đã đóng ${counts.closed}`, exact: true }).waitFor();
        // Drain this navigation's assets before another case can cancel them.
        await page.waitForLoadState('networkidle');
        await page.evaluate(() => document.fonts.ready);
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        const first = tabs.getByRole('tab').first();
        await first.focus();
        for (const key of ['initial', 'End', 'ArrowRight', 'ArrowLeft', 'Home', 'ArrowRight']) {
          if (key !== 'initial') await page.keyboard.press(key);
          // Wait for the URL-driven selection and its stronger font to paint.
          await page.waitForFunction(() => document.activeElement?.getAttribute('aria-selected') === 'true');
          await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
          const geometry = await tabs.evaluate(root => {
            const rect = el => { const r = el.getBoundingClientRect(); return { left:r.left, right:r.right, top:r.top, bottom:r.bottom }; };
            const clipBounds = el => {
              const b = { left:0, right:innerWidth, top:0, bottom:innerHeight };
              for (let p = el.parentElement; p; p = p.parentElement) {
                const style = getComputedStyle(p), r = p.getBoundingClientRect();
                if (/(auto|scroll|hidden|clip)/.test(style.overflowX)) { b.left = Math.max(b.left, r.left+p.clientLeft); b.right = Math.min(b.right, r.left+p.clientLeft+p.clientWidth); }
                if (/(auto|scroll|hidden|clip)/.test(style.overflowY)) { b.top = Math.max(b.top, r.top+p.clientTop); b.bottom = Math.min(b.bottom, r.top+p.clientTop+p.clientHeight); }
              }
              return b;
            };
            const outside = (r,b) => r.left < b.left-0.5 || r.right > b.right+0.5 || r.top < b.top-0.5 || r.bottom > b.bottom+0.5;
            const clipped = [];
            for (const tab of root.querySelectorAll('[role=tab]')) {
              const count = tab.querySelector('.ops-count'), bounds = clipBounds(count);
              if (outside(rect(count), bounds)) clipped.push({ text:count.textContent, kind:'badge', rect:rect(count), bounds });
              const walker = document.createTreeWalker(tab, NodeFilter.SHOW_TEXT);
              while (walker.nextNode()) {
                const node = walker.currentNode;
                for (let i=0; i<node.length; i++) {
                  if (!node.textContent[i].trim()) continue;
                  const range = document.createRange(); range.setStart(node,i); range.setEnd(node,i+1);
                  const r = rect(range), b = clipBounds(node.parentElement);
                  if (outside(r,b)) clipped.push({ text:tab.textContent, glyph:node.textContent[i], kind:'glyph', rect:r, bounds:b });
                }
              }
            }
            return { clipped, selected:root.querySelector('[aria-selected=true]')?.textContent, focused:document.activeElement?.textContent, clientWidth:root.clientWidth, scrollWidth:root.scrollWidth, scrollLeft:root.scrollLeft, documentOverflow:document.documentElement.scrollWidth>innerWidth };
          });
          results.push({ width, scenario, key, ...geometry });
          if (process.env.OPS_R6_SHOTS && ['initial','End'].includes(key)) await page.screenshot({path:`${dir}/${scenario}-${width}-${key}.png`});
          assert.equal(geometry.focused, geometry.selected);
        }
      }
    }
    if (process.env.OPS_R6_SHOTS) await writeFile(`${dir}/geometry.json`, JSON.stringify(results,null,2));
    assert.deepEqual(results.filter(r => r.clipped.length || r.documentOverflow), [], 'All label glyphs and complete badges must fit their clipping ancestors, including after End/Arrow navigation');
  } finally { await browser.close(); }
});
test('R5 Shipments: selected eligible IDs, confirmation, busy and partial deliver', { timeout: 25000 }, async () => {
  const browser = await launchChromium();
  let release;
  try {
    const { page, calls } = await setup(browser);
    let reverse = false;
    await page.route('**/api/admin/shipments**', route => {
      const items = [101,202,303,404].map((id,i) => ({id,code:`TR-${id}`,customerName:'QA',email:'qa@example.test',shipmentStatus:i<2?'Shipped':i===2?'Processing':'Delivered',addedAt:'2026-12-01T10:00:00Z'}));
      return route.fulfill({ json: { items:reverse?items.reverse():items,counts:{all:4,shipped:2,processing:1,delivered:1} } });
    });
    const gate = new Promise(resolve => { release=resolve; });
    const delivered=[];
    await page.route('**/api/admin/shipments/*/deliver', async route => {
      delivered.push(Number(new URL(route.request().url()).pathname.split('/').at(-2)));
      await gate;
      if (delivered.at(-1)===202) { expectFixtureResponse(route.request(),500); return route.fulfill({status:500,json:{detail:'QA deliver error'}}); }
      return route.fulfill({json:{}});
    });
    await page.clock.install();
    await page.goto(`${origin}/ops/shipments`);
    await page.getByLabel('Chọn dòng 1', {exact:true}).check();
    await page.getByLabel('Chọn dòng 2', {exact:true}).check();
    await page.getByLabel('Chọn dòng 3', {exact:true}).check();
    reverse = true;
    await page.clock.runFor(30001);
    await page.waitForFunction(() => document.querySelector('tbody tr')?.textContent.includes('TR-404'), {timeout:5000});
    assert.equal(await page.getByLabel('Chọn dòng 1',{exact:true}).isChecked(),false);
    assert.equal(await page.getByLabel('Chọn dòng 4',{exact:true}).isChecked(),true);
    const bulk = page.getByRole('button',{name:'Đã giao đã chọn (2)',exact:true});
    await bulk.click({timeout:5000});
    assert.deepEqual(delivered,[]);
    const modal=page.getByRole('dialog');
    assert.match(await modal.innerText(), /2.*3/s);
    if (process.env.OPS_REMAINING_SHOTS) {
      await mkdir('../_shots/ops-redesign/remaining-rework',{recursive:true});
      for (const width of [1280,2560]) {
        await page.setViewportSize({width,height:1100});
        await page.screenshot({path:`../_shots/ops-redesign/remaining-rework/shipments-confirm-${width}.png`});
      }
    }
    await modal.getByRole('button',{name:'Huỷ',exact:true}).click();
    assert.deepEqual(delivered,[]);
    await bulk.click();
    await page.getByRole('dialog').getByRole('button',{name:'Xác nhận đã giao',exact:true}).click();
    await page.waitForFunction(() => document.querySelector('.ops-dialog button:disabled'));
    assert.equal(await page.getByLabel('Chọn dòng 1',{exact:true}).isDisabled(),true);
    release();
    await page.getByRole('status').filter({hasText:'Đã giao 1/2 vận đơn; 1 lỗi'}).waitFor();
    assert.deepEqual(delivered,[101,202]);
    assert.equal(calls.filter(c=>c.path.includes('simulate-all') && c.method==='POST').length,0);
    assert.equal(await page.getByRole('checkbox',{checked:true}).count(),0);
    await page.getByLabel('Chọn dòng 1',{exact:true}).check();
    await page.getByRole('tab',{name:/^Đang giao/}).click();
    await page.waitForURL('**status=Shipped*');
    await page.waitForFunction(() => !document.querySelector('table input[type=checkbox]:checked'));
    assert.equal(await page.getByRole('checkbox',{checked:true}).count(),0);
  } finally { release?.(); await browser.close(); }
});
test('R5 Shipments: non-acting role cannot bulk deliver', {timeout:15000}, async()=>{
  const browser=await launchChromium();
  try {
    const {page}=await setup(browser);
    await page.route('**/api/auth/me',route=>route.fulfill({json:{id:1,name:'QA',role:'Support'}}));
    await page.goto(`${origin}/ops/shipments`);
    await page.getByLabel('Chọn dòng 1',{exact:true}).check();
    assert.equal(await page.getByRole('button',{name:/Đã giao đã chọn/}).count(),0);
  } finally {await browser.close();}
});
test('R4 Mappings: short words and actions stay intact beside a long product at 1280', { timeout: 20000 }, async () => {
  const browser = await launchChromium();
  try {
    const { page } = await setup(browser);
    await page.route('**/api/admin/mappings*', route => route.fulfill({ json: [{ id:1, supplierId:1, supplier:'Garment', productName:'Sản phẩm với tên rất dài '.repeat(30), productType:'Tee', variantMatched:true, productSku:'LONGSKU', color:'Black', size:'M', supplierVariantId:'G-001', supplierColor:'Black', cost:12, inStock:true }] }));
    await page.goto(`${origin}/ops/suppliers`);
    const table = page.getByRole('table', { name: 'Liên kết sản phẩm với xưởng', exact: true });
    await table.locator('tbody tr').waitFor();
    const measurements = await table.evaluate(el => {
      const row = el.querySelector('tbody tr');
      const lines = element => {
        const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT); const ys=[];
        while (walker.nextNode()) {
          const node=walker.currentNode;
          for(let i=0;i<node.length;i++) { if(!node.textContent[i].trim()) continue; const r=document.createRange(); r.setStart(node,i);r.setEnd(node,i+1);ys.push(Math.round(r.getBoundingClientRect().y)); }
        }
        return new Set(ys).size;
      };
      return { words:[lines(row.cells[1]),lines(row.cells[3]),lines(row.cells[8].querySelector('button'))], productLines:lines(row.cells[2]), overflow:document.documentElement.scrollWidth>innerWidth };
    });
    assert.deepEqual(measurements.words,[1,1,1]);
    assert.ok(measurements.productLines>1); assert.equal(measurements.overflow,false);
    if (process.env.OPS_REMAINING_SHOTS) {
      await mkdir('../_shots/ops-redesign/remaining-rework', {recursive:true});
      await table.scrollIntoViewIfNeeded();
      await page.screenshot({path:'../_shots/ops-redesign/remaining-rework/mappings-1280.png'});
      await page.setViewportSize({width:2560,height:1100});
      await page.screenshot({path:'../_shots/ops-redesign/remaining-rework/mappings-2560.png'});
    }
  } finally { await browser.close(); }
});
test('R3 CSV: exports current and edited form prices in actual download', { timeout: 20000 }, async () => {
  const browser = await launchChromium();
  try {
    const { page } = await setup(browser);
    await page.goto(`${origin}/ops/products/1`);
    const price = page.getByTitle('Đặt giá cho cả nhóm').first();
    await price.waitFor();
    await page.getByLabel('Chọn dòng 1', { exact: true }).check();
    const csv = async () => {
      const pending = page.waitForEvent('download');
      await page.getByRole('button', { name: 'Xuất CSV đã chọn (1)', exact: true }).click();
      return readFile(await (await pending).path(), 'utf8');
    };
    assert.match(await csv(), /\$\s*25\.00/);
    await price.fill('31.75'); await price.blur();
    const editedCsv = await csv();
    assert.match(editedCsv, /\$\s*31\.75/);
    if (process.env.OPS_REMAINING_SHOTS) {
      await mkdir('../_shots/ops-redesign/remaining-rework',{recursive:true});
      await writeFile('../_shots/ops-redesign/remaining-rework/variants-edited-price.csv',editedCsv);
    }
    // Exercise quoting and spreadsheet formula protection in a visible selected cell.
    await page.locator('tbody tr[data-picked="true"] td').nth(1).evaluate(el => { el.textContent = '=SUM(1,2) "quoted"'; });
    assert.match(await csv(), /"'=SUM\(1,2\) ""quoted"""/);
  } finally { await browser.close(); }
});
test('R2 Exceptions: tabs preserve URL filters through reload and history', { timeout: 20000 }, async () => {
  const browser = await launchChromium();
  try {
    const { page } = await setup(browser);
    await page.goto(`${origin}/ops/exceptions?q=needle&code=CUSTOMER_REQUEST&sort=confidence&pageSize=50&page=2&id=60`);
    await page.locator('.ex-it').first().waitFor();
    await page.getByRole('tab', { name: 'Đã xử lý', exact: true }).click();
    const check = () => {
      const p = new URL(page.url()).searchParams;
      for (const [k,v] of Object.entries({q:'needle',code:'CUSTOMER_REQUEST',sort:'confidence',pageSize:'50'})) assert.equal(p.get(k),v);
      assert.equal(p.has('id'), false); assert.equal(p.has('page'), false);
    };
    check();
    await page.reload(); await page.locator('.ex-it').first().waitFor(); check();
    await page.goBack();
    assert.equal(new URL(page.url()).searchParams.get('page'), '2');
    await page.goForward(); await page.locator('.ex-it').first().waitFor(); check();
    assert.equal(await page.getByLabel('Tìm vấn đề').inputValue(), 'needle');
    assert.equal(await page.getByLabel('Số dòng mỗi trang').inputValue(), '50');
  } finally { await browser.close(); }
});
test('Exceptions: URL filters and shared pagination survive reload', { timeout: 15000 }, async () => {
  const browser = await launchChromium();
  try {
    const { page } = await setup(browser);
    await page.goto(`${origin}/ops/exceptions?q=needle&code=CUSTOMER_REQUEST&sort=confidence`);
    await page.getByLabel('Tìm vấn đề').waitFor({ timeout: 5000 });
    assert.equal(await page.getByLabel('Tìm vấn đề').inputValue(), 'needle');
    await page.getByLabel('Số dòng mỗi trang').waitFor();
    assert.equal(await page.locator('.ex-it').count(), 20);
  } finally { for (const context of browser.contexts()) for (const page of context.pages()) await page.waitForLoadState('networkidle').catch(() => {}); await browser.close(); }
});
if (process.env.OPS_REMAINING_SHOTS) test('Visual: remaining pages at 1280/2560/390 without viewport overflow', { timeout: 180000 }, async () => {
  const browser = await launchChromium();
  const results = [];
  try {
    const { page } = await setup(browser);
    const dir = '../_shots/ops-redesign/remaining-fixture';
    await mkdir(dir, { recursive: true });
    for (const width of [1280, 2560, 390]) for (const path of ['shipments', 'exceptions', 'inbox', 'products', 'products/new', 'products/1', 'suppliers', 'storefront', 'storefront?tab=collections', 'storefront?tab=home', 'reports', 'settings', 'settings?tab=users']) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 1100 });
      await page.goto(`${origin}/ops/${path}`);
      await page.waitForLoadState('networkidle');
      await page.evaluate(() => document.fonts.ready);
      const measurements = await page.evaluate(() => ({ overflow: document.documentElement.scrollWidth > innerWidth, boundary: !!document.querySelector('.ops-load-page[role=alert]') }));
      results.push({ width, path, ...measurements });
      await page.screenshot({ path: `${dir}/${path.replaceAll(/[^a-z0-9]/gi, '-')}-${width}.png`, fullPage: false });
    }
    await writeFile(`${dir}/geometry.json`, JSON.stringify(results, null, 2));
    assert.deepEqual(results.filter(item => item.overflow || item.boundary), []);
  } finally { await browser.close(); }
});
test('Shipments: pagination and shared tab/header primitives', { timeout: 15000 }, async () => {
  const browser = await launchChromium();
  try {
    const { page } = await setup(browser);
    await page.goto(`${origin}/ops/shipments`);
    await page.getByLabel('Số dòng mỗi trang').waitFor({ timeout: 5000 });
    assert.equal(await page.locator('tbody tr').count(), 20);
    assert.equal(await page.locator('.ops-page-head h1').innerText(), 'Vận đơn');
    assert.equal(await page.locator('.ops-tabs [role=tab]').count(), 4);
  } finally { for (const context of browser.contexts()) for (const page of context.pages()) await page.waitForLoadState('networkidle').catch(() => {}); await browser.close(); }
});
test('Suppliers: shared list pagination, selection and CSV export', { timeout: 30000 }, async () => {
  const browser = await launchChromium();
  try {
    const { page } = await setup(browser);
    await page.goto(`${origin}/ops/suppliers`);
    const section = page.getByRole('region', { name: 'Danh sách xưởng' });
    await section.getByLabel('Số dòng mỗi trang').waitFor({ timeout: 5000 });
    assert.equal(await section.locator('tbody tr').count(), 20);
    await section.getByRole('button', { name: 'Sau', exact: true }).click();
    await section.getByLabel('Chọn dòng 21', { exact: true }).waitFor();
    await section.getByLabel('Chọn tất cả trên trang').check();
    const download = page.waitForEvent('download');
    await section.getByRole('button', { name: 'Xuất CSV đã chọn (20)', exact: true }).click();
    assert.equal((await download).suggestedFilename(), 'suppliers.csv');
    await section.getByLabel('Số dòng mỗi trang').selectOption('100');
    await page.waitForFunction(() => document.querySelectorAll('table[aria-label="Danh sách xưởng"] tbody tr').length === 65);
    assert.equal(await section.getByRole('checkbox', { checked: true }).count(), 0);
  } finally { for (const context of browser.contexts()) for (const page of context.pages()) await page.waitForLoadState('networkidle').catch(() => {}); await browser.close(); }
});
test('R1 Inbox: out-of-range URL and shrinking total refetch the effective page', { timeout: 25000 }, async () => {
  const browser = await launchChromium();
  try {
    const state = { inboxTotal: 65 };
    const { page, calls } = await setup(browser, state);
    await page.goto(`${origin}/ops/inbox?page=9&q=hello`);
    await page.waitForURL('**page=4*', { timeout: 5000 });
    await page.getByLabel('Chọn hội thoại 61', { exact: true }).waitFor();
    assert.equal(await page.locator('.inbox-list-item').count(), 5);
    assert.ok(calls.some(c => c.path === '/api/admin/inbox' && new URLSearchParams(c.query).get('offset') === '60'));
    assert.match(await page.locator('.ops-pagination').innerText(), /61–65 \/ 65/);
    await page.getByLabel('Chọn hội thoại 61', { exact: true }).check();
    state.inboxTotal = 22;
    await page.getByRole('button', { name: 'Đánh dấu đã đọc', exact: true }).click();
    await page.waitForURL('**page=2*');
    await page.getByLabel('Chọn hội thoại 21', { exact: true }).waitFor();
    assert.equal(await page.locator('.inbox-list-item').count(), 2);
    assert.match(await page.locator('.ops-pagination').innerText(), /21–22 \/ 22/);
    assert.equal(await page.getByRole('checkbox', { checked: true }).count(), 0);
    assert.ok(calls.some(c => c.path === '/api/admin/inbox' && new URLSearchParams(c.query).get('offset') === '20'));
  } finally { await browser.close(); }
});
test('Inbox: server pages, URL search, select page and mark read using existing detail GET', { timeout: 30000 }, async () => {
  const browser = await launchChromium();
  try {
    const { page, calls } = await setup(browser);
    await page.goto(`${origin}/ops/inbox?q=hello`);
    await page.getByLabel('Số dòng mỗi trang').waitFor({ timeout: 5000 });
    assert.equal(await page.getByLabel('Tìm hội thoại').inputValue(), 'hello');
    assert.equal(await page.locator('.inbox-list-item').count(), 20);
    await page.getByRole('button', { name: 'Sau', exact: true }).click();
    await page.getByLabel('Chọn hội thoại 21', { exact: true }).waitFor();
    await page.getByLabel('Chọn tất cả hội thoại trên trang').check();
    await page.getByRole('button', { name: 'Đánh dấu đã đọc', exact: true }).click();
    await page.getByRole('status').filter({ hasText: 'Đã đánh dấu 20 hội thoại đã đọc' }).waitFor();
    for (let id=21; id<=40; id++) assert.ok(calls.some(c => c.path === `/api/admin/inbox/${id}` && c.method === 'GET'));
    await page.waitForLoadState('networkidle');
    await page.reload();
    await page.getByLabel('Chọn hội thoại 21', { exact: true }).waitFor();
  } finally { for (const context of browser.contexts()) for (const page of context.pages()) await page.waitForLoadState('networkidle').catch(() => {}); await browser.close(); }
});
test('Products: skeleton, empty, retry error and partial delete toast', { timeout: 30000 }, async () => {
  const browser = await launchChromium();
  let release;
  try {
    const { page } = await setup(browser);
    const gate = new Promise(resolve => { release = resolve; });
    let mode = 'loading';
    await page.route('**/api/admin/products?*', route => route.fallback());
    await page.route('**/api/admin/products', async route => {
      if (mode === 'loading') await gate;
      if (mode === 'error') { expectFixtureResponse(route.request(), 500); return route.fulfill({ status: 500, json: { detail: 'QA lỗi tải' } }); }
      if (mode === 'empty') return route.fulfill({ json: [] });
      return route.fallback();
    });
    await page.goto(`${origin}/ops/products`);
    await page.getByLabel('Đang tải dữ liệu', { exact: true }).waitFor();
    mode = 'empty'; release();
    await page.getByText('Chưa có sản phẩm', { exact: true }).waitFor();
    mode = 'error'; await page.reload();
    await page.getByRole('alert').filter({ hasText: 'QA lỗi tải' }).waitFor();
    mode = 'rows'; await page.getByRole('button', { name: 'Thử lại', exact: true }).click();
    await page.getByLabel('Chọn tất cả sản phẩm', { exact: true }).check();
    await page.route('**/api/admin/products/1', async route => {
      if (route.request().method() === 'DELETE') { expectFixtureResponse(route.request(), 500); return route.fulfill({ status: 500, json: { detail: 'QA lỗi xoá' } }); }
      return route.fallback();
    });
    await page.getByRole('button', { name: 'Xoá đã chọn', exact: true }).click();
    const geometry = await page.locator('.ops-modal-bg').evaluate(el => { const r = el.getBoundingClientRect(); return { x:r.x,y:r.y,w:r.width,h:r.height,vw:innerWidth,vh:innerHeight }; });
    assert.deepEqual([geometry.x,geometry.y,geometry.w,geometry.h], [0,0,geometry.vw,geometry.vh]);
    await page.getByRole('dialog').getByRole('button', { name: 'Xoá sản phẩm', exact: true }).click();
    await page.getByRole('status').filter({ hasText: 'Đã xoá 19/20 sản phẩm; 1 lỗi' }).waitFor();
  } finally { release?.(); for (const context of browser.contexts()) for (const page of context.pages()) await page.waitForLoadState('networkidle').catch(() => {}); await browser.close(); }
});
test('Products: hide bulk asks confirmation before API writes', { timeout: 15000 }, async () => {
  const browser = await launchChromium();
  try {
    const { page, calls } = await setup(browser);
    await page.goto(`${origin}/ops/products`);
    await page.getByLabel('Chọn tất cả sản phẩm', { exact: true }).check();
    await page.getByRole('button', { name: 'Chuyển nháp', exact: true }).click();
    await page.getByRole('dialog').waitFor({ timeout: 3000 });
    assert.equal(calls.filter(c => c.method === 'PATCH').length, 0);
    await page.getByRole('dialog').getByRole('button', { name: 'Chuyển nháp', exact: true }).click();
    await page.getByRole('status').filter({ hasText: 'Đã chuyển 20 sản phẩm sang bản nháp' }).waitFor();
    assert.equal(calls.filter(c => c.method === 'PATCH').length, 20);
  } finally { for (const context of browser.contexts()) for (const page of context.pages()) await page.waitForLoadState('networkidle').catch(() => {}); await browser.close(); }
});
test('Products: URL filters, pagination, page selection, confirmed bulk delete', { timeout: 45000 }, async () => {
  const browser = await launchChromium();
  try {
    const { page, calls } = await setup(browser);
    await page.goto(`${origin}/ops/products?q=shirt&sort=name`);
    await page.getByLabel('Số dòng mỗi trang').waitFor({ timeout: 5000 });
    assert.equal(await page.getByLabel('Tìm sản phẩm').inputValue(), 'shirt');
    assert.equal(await page.locator('tbody tr').count(), 20);
    await page.getByRole('button', { name: 'Sau', exact: true }).click();
    await page.waitForURL('**page=2*');
    await page.getByLabel('Chọn tất cả sản phẩm', { exact: true }).check();
    assert.equal(await page.getByRole('checkbox', { checked: true }).count(), 21);
    await page.getByRole('button', { name: 'Xoá đã chọn', exact: true }).click();
    assert.equal(calls.filter(c => c.method === 'DELETE').length, 0);
    const modal = page.getByRole('dialog');
    await modal.getByRole('button', { name: 'Xoá sản phẩm', exact: true }).click();
    await page.getByRole('status').filter({ hasText: 'Đã xoá 20 sản phẩm' }).waitFor();
    assert.equal(calls.filter(c => c.method === 'DELETE').length, 20);
    await page.getByLabel('Số dòng mỗi trang').selectOption('50');
    await page.waitForURL('**pageSize=50*');
    await page.waitForFunction(() => document.querySelectorAll('tbody tr').length === 50);
    assert.equal(await page.locator('tbody tr').count(), 50);
    await page.waitForLoadState('networkidle');
    await page.reload();
    await page.getByLabel('Số dòng mỗi trang').waitFor();
    assert.equal(await page.getByLabel('Tìm sản phẩm').inputValue(), 'shirt');
  } finally { for (const context of browser.contexts()) for (const page of context.pages()) await page.waitForLoadState('networkidle').catch(() => {}); await browser.close(); }
});
