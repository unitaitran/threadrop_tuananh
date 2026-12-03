import assert from 'node:assert/strict';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';

// Real rebuilt API + disposable SQLite, never intercepted responses or production.
const origin = process.env.LOC_ORIGIN || 'http://127.0.0.1:5187';
assert.equal(new URL(origin).port, '5187', 'Only the owned isolated stack is permitted');
const token = readFileSync(process.env.LOC_TOKEN, 'utf8');
const output = 'D:/threadrop/P-115/audit/fix/loC/candidate-runtime';
mkdirSync(output, { recursive: true });
const proof = { kind: 'candidate-runtime/synthetic-SQLite', interceptedResponses: 0, productionAcceptance: 'pending-owner-reload', http: {}, viewports: [], pageErrors: [], consoleErrors: [], requestFailures: [], badResponses: [], geometry: [] };
async function get(path) {
 const r = await fetch(`${origin}${path}`, { headers: { Authorization: `Bearer ${token}` } });
 assert.equal(r.status, 200, path); return r.json();
}
const first = await get('/api/admin/inbox?filter=bot&offset=0&limit=50');
assert.equal(first.total, 219); assert.equal(first.items.length, 50); assert.equal(first.offset, 0); assert.equal(first.limit, 50); assert.equal(first.hasMore, true);
const last = await get('/api/admin/inbox?filter=bot&offset=200&limit=50');
assert.equal(last.items.length, 19); assert.equal(last.hasMore, false);
const needle = await get('/api/admin/inbox?filter=bot&offset=0&limit=50&q=needle');
assert.equal(needle.total, 1); assert.equal(needle.items[0].customerName, 'Fixture Buyer 219');
const mappings = await get('/api/admin/mappings');
const match = mappings.find(x => x.color === 'Black'), mismatch = mappings.find(x => x.color === 'Forest');
assert.equal(match.variantMatched, true); assert.equal(match.productSku, 'FIX-BLA-3XL');
assert.equal(mismatch.variantMatched, false); for (const key of ['productImage','productSku','productPrice']) assert.equal(mismatch[key], null);
const order = await get('/api/admin/orders/1'); assert.equal(order.code, 'TD4'); assert.equal(order.emails[0].sentAt, null); assert.equal(order.emails[0].deliveryStatus, 'notConfigured');
const dash = await get('/api/admin/dashboard?days=7'); assert.deepEqual(dash.support.topIntents.map(x => x.intent).sort(), ['sales','save_email']);
proof.http = { first: { total:first.total, offset:first.offset, limit:first.limit, hasMore:first.hasMore, items:first.items.length }, last: { total:last.total, hasMore:last.hasMore, items:last.items.length }, needle: { total:needle.total, name:needle.items[0].customerName }, mappings, email: { sentAt: order.emails[0].sentAt, deliveryStatus: order.emails[0].deliveryStatus }, intents:dash.support.topIntents };
let browser;
try {
 browser = await chromium.launch({ channel:'msedge', headless:true });
 for (const width of [1440,390]) {
  const height = width === 1440 ? 900 : 844;
  const context = await browser.newContext({ viewport:{width,height} });
  try {
   await context.addInitScript(t => localStorage.setItem('tr_token', t), token);
   const page = await context.newPage(); page.setDefaultTimeout(15000);
   page.on('pageerror', e => proof.pageErrors.push(e.message));
   page.on('console', m => { if(m.type()==='error') proof.consoleErrors.push(m.text()); });
   page.on('requestfailed', r => proof.requestFailures.push({url:r.url().split('?')[0],error:r.failure()?.errorText}));
   page.on('response', r => { if(r.status()>=400) proof.badResponses.push({url:r.url().split('?')[0],status:r.status()}); });
   await context.route('**/*', route => {
    const req = route.request();
    const url = new URL(req.url());
    const allowed = url.origin === origin || ['fonts.googleapis.com','fonts.gstatic.com'].includes(url.hostname);
    if (!['GET','HEAD','OPTIONS'].includes(req.method()) || !allowed) return route.abort('blockedbyclient');
    return route.continue();
   });
   const shot = async name => {
    await page.evaluate(() => document.fonts.ready);
    await page.locator('img').evaluateAll(imgs => Promise.all(imgs.map(i => i.decode().catch(() => {}))));
    const geometry = await page.evaluate(() => ({width:innerWidth,docWidth:document.documentElement.scrollWidth,scrollX}));
    assert.ok(geometry.docWidth <= width, `${name}: document overflow`); assert.equal(geometry.scrollX,0);
    proof.geometry.push({name,...geometry});
    await page.screenshot({ path:`${output}/after-${name}-${width}.png`, animations:'disabled' });
   };
   await page.goto(`${origin}/ops/inbox?filter=bot`);
   await page.waitForFunction(() => document.querySelector('.inbox-list-footer')?.textContent.includes('50 / 219'));
   await shot('inbox-first');
   for (const count of [100,150,200,219]) {
    await page.getByRole('button',{name:'Tải thêm',exact:true}).click();
    await page.waitForFunction(n => document.querySelectorAll('.inbox-list-item').length === n,count);
   }
   assert.equal(await page.locator('.inbox-list-item').count(),219);
   assert.equal(await page.getByRole('button',{name:'Tải thêm',exact:true}).count(),0);
   await shot('inbox-all219');
   await page.getByRole('searchbox',{name:'Tìm hội thoại'}).fill('needle');
   await page.waitForFunction(() => document.querySelector('.inbox-list-footer')?.textContent.includes('1 / 1'));
   assert.match(await page.locator('.inbox-list').innerText(), /Fixture Buyer 219/);
   await shot('inbox-search-outside200');
   await page.goto(`${origin}/ops/suppliers`);
   await page.getByRole('button',{name:'Thêm liên kết',exact:true}).waitFor();
   await page.getByText('EXT-FOREST',{exact:true}).waitFor();
   await shot('mapping-list');
   const row = sku => page.locator('tr').filter({has:page.getByText(sku,{exact:true})});
   for (const [sku,valid] of [['EXT-BLA',true],['EXT-FOREST',false]]) {
    await row(sku).getByRole('button',{name:/Sửa/}).click();
    const modal = page.getByRole('dialog'); await modal.waitFor();
    if(valid) { await modal.getByText('FIX-BLA-3XL',{exact:true}).waitFor(); assert.match(await modal.innerText(),/Lãi gộp ước tính/); }
    else { await modal.getByText(/Chưa khớp variant/).waitFor(); assert.doesNotMatch(await modal.innerText(),/FIX-BLA-3XL|Lãi gộp ước tính/); }
    await shot(`mapping-edit-${valid?'match':'mismatch'}`);
    await modal.getByRole('button',{name:'Huỷ',exact:true}).click();
   }
   await page.getByRole('button',{name:'Thêm liên kết',exact:true}).click();
   const modal = page.getByRole('dialog');
   for(const [color,size,valid,label] of [['Black','3XL',true,'match'],['Forest','2XL',false,'mismatch'],['White','M',false,'ambiguous']]) {
    await modal.locator('label.field').filter({has:page.getByText('Màu (theo Threadrop)',{exact:true})}).locator('input').fill(color);
    await modal.locator('label.field').filter({has:page.getByText('Kích cỡ',{exact:true})}).locator('input').fill(size);
    if(valid) { await modal.getByText('FIX-BLA-3XL',{exact:true}).waitFor(); assert.match(await modal.innerText(),/Lãi gộp ước tính/); }
    else { await modal.getByText(/Chưa khớp variant/).waitFor(); assert.doesNotMatch(await modal.innerText(),/FIX-BLA-3XL|Lãi gộp ước tính/); }
    await shot(`mapping-create-${label}`);
   }
   await modal.getByText('Còn hàng tại xưởng',{exact:true}).scrollIntoViewIfNeeded();
   await shot('mapping-create-form-tail');
   await modal.getByRole('button',{name:'Huỷ',exact:true}).click();
   await page.goto(`${origin}/ops/exceptions?id=1`);
   await page.getByRole('tab',{name:/Hội thoại/}).click();
   await page.getByText('Chưa gửi',{exact:true}).waitFor();
   const email = page.locator('.ex-email-item').filter({hasText:'TD4 fixture email'});
   assert.doesNotMatch(await email.innerText(), /07:00 01-01/);
   await email.scrollIntoViewIfNeeded(); await shot('td4-email-unsent');
   await page.goto(`${origin}/ops/reports`);
   await page.getByText('Tư vấn sản phẩm',{exact:true}).waitFor();
   await page.getByText('Lưu email',{exact:true}).waitFor();
   await page.getByText('Lưu email',{exact:true}).scrollIntoViewIfNeeded();
   await shot('reports-distinct-intents');
   proof.viewports.push({width,height, passed:['pagination50-219','server-search-outside200','edit-match','edit-mismatch','create-match','create-mismatch','create-ambiguous','TD4-null-email','sales-save_email-labels']});
  } finally { await context.close(); }
 }
 assert.deepEqual(proof.pageErrors,[]); assert.deepEqual(proof.consoleErrors,[]); assert.deepEqual(proof.badResponses,[]);
 console.log(JSON.stringify({ http:proof.http.first, viewports:proof.viewports, pageErrors:proof.pageErrors, badResponses:proof.badResponses }));
} finally { if(browser) await browser.close(); writeFileSync(`${output}/checks.json`,JSON.stringify(proof,null,2)); }
