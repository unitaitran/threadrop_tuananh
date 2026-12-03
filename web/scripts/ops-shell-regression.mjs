/** Shell/Login browser regression. All API requests are fixtures, no DB writes.
 * PLAYWRIGHT_CHANNEL=msedge STORE_ORIGIN=http://localhost:5299 node scripts/ops-shell-regression.mjs
 * Password/token literals below are synthetic test data, not credentials.
 */
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { launchChromium, expectFixtureResponse, browserDiagnosticsSnapshot } from '../tests/playwright-browser.mjs';
const origin = process.env.STORE_ORIGIN || 'http://localhost:5299';
const shots = process.env.OPS_SHOTS || '../_shots/ops-shell';
// Negative controls run the real suite/gates, never production code changes.
const sentinel = process.env.OPS_SHELL_SENTINEL;
assert.ok(!sentinel || ['console', 'render'].includes(sentinel), 'Unknown OPS_SHELL_SENTINEL');
const results = [], mutations = [];
function check(name, ok, detail) { results.push({ name, ok: !!ok, detail }); assert.ok(ok, `${name}: ${JSON.stringify(detail)}`); }
const user = role => ({ id: 1, name: 'Nhân viên kiểm thử giao diện', role });
const links = ['orders','shipments','exceptions','inbox','products','suppliers','storefront','reports','settings'].map(x => `/ops/${x}`);
const roles = { Admin: links, Ops: links, Listing: ['/ops/products'], Fulfill: links.slice(0,3), Support: links.slice(0,5) };
const browser = await launchChromium();
async function session({ width = 1280, role = 'Admin', signedIn = false, login, invite, accept, zero } = {}, run) {
  const ctx = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 1000 } });
  try {
    if (signedIn) await ctx.addInitScript(o => { if (location.origin === o) localStorage.setItem('tr_token', 'isolated-shell-fixture'); }, new URL(origin).origin);
    await ctx.route('**/api/**', async route => {
      const req = route.request(), path = new URL(req.url()).pathname;
      if (req.method() !== 'GET') mutations.push({ path, method: req.method() });
      if (path === '/api/auth/me') return route.fulfill({ json: user(role) });
      if (path === '/api/auth/login' && login) return login(route);
      if (path === '/api/auth/invite' && invite) return invite(route);
      if (path === '/api/auth/accept-invite' && accept) return accept(route);
      if (path === '/api/admin/meta') return route.fulfill({ json: { orders: zero ? 0 : 45, exceptions: zero ? 0 : 2, inbox: zero ? 0 : 3, suppliers: [] } });
      if (path === '/api/admin/orders') return route.fulfill({ json: {
        items: Array.from({ length: 8 }, (_, i) => ({ id: i+1, code: `TR-${1045-i}`, name: `Khách kiểm thử ${i+1}`, email: `qa${i+1}@example.test`, status: 'Shipped', total: 39.5, placedAt: '2026-11-29T03:30:00Z', channel: 'web', supplier: 'Printful', shippingMethod: 'Standard', lines: [], checks: [], allowed: [] })),
        total: 8, page: 1, pageSize: 20, counts: { Shipped: 8 }, approvable: 0, updatedAt: '2026-11-30T12:00:00Z',
      } });
      // Products consumes Row[], not the Orders paged DTO. Render sentinel
      // deliberately replays the old contract violation through the real boundary.
      if (path === '/api/admin/products') return route.fulfill({ json: sentinel === 'render' && role === 'Listing' ? { items: [], total: 0 } : [] });
      expectFixtureResponse(req, 404);
      return route.fulfill({ status: 404, json: { title: 'Fixture empty' } });
    });
    const page = await ctx.newPage(); page.setDefaultTimeout(10000);
    await run(page); await page.waitForLoadState('networkidle');
  } finally { await ctx.close(); }
}
async function capture(page, name) {
  await page.waitForLoadState('networkidle'); await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(280);
  await page.screenshot({ path: `${shots}/${name}.png` });
}
async function routedBody(page, role, scenario) {
  await page.waitForLoadState('networkidle');
  check(`${scenario}: no route ErrorBoundary`, await page.getByRole('heading', { name: 'Không thể mở trang', exact: true }).count() === 0);
  const listing = role === 'Listing';
  check(`${scenario}: routed heading visible`, await page.getByRole('heading', { level: 1, name: listing ? 'Sản phẩm' : 'Đơn hàng', exact: true }).isVisible());
  if (listing) {
    check(`${scenario}: Products body rendered`, await page.getByRole('searchbox', { name: 'Tìm sản phẩm', exact: true }).isVisible() && await page.getByText('Chưa có sản phẩm', { exact: true }).isVisible());
  } else {
    check(`${scenario}: Orders body rendered`, await page.getByText('TR-1045', { exact: true }).isVisible());
  }
}
async function submit(page) {
  await page.getByLabel('Email nhân viên', { exact: true }).fill('qa@example.test');
  await page.getByLabel('Mật khẩu', { exact: true }).fill('synthetic-fixture-password');
  await page.getByRole('button', { name: 'Đăng nhập quản trị', exact: true }).click();
}
async function fail(route, status, detail) { expectFixtureResponse(route.request(), status); return route.fulfill({ status, json: { detail } }); }
const token = page => page.evaluate(() => localStorage.getItem('tr_token'));
try {
  await mkdir(shots, { recursive: true });
  for (const width of [1280,2560,390]) {
    await session({ width }, async page => {
      await page.goto(`${origin}/threadropadmin`); await page.locator('#ops-email').waitFor();
      check(`${width}: shared Login Inputs`, await page.locator('.ops-input > input').count() === 2);
      check(`${width}: shared primary submit`, await page.locator('button.ops-btn[type="submit"][data-variant="primary"]').count() === 1);
      check(`${width}: semantic heading`, await page.getByRole('heading', { level: 1, name: 'Threadrop Admin' }).count() === 1);
      const g = await page.locator('.ops-auth-card').evaluate(el => { const r=el.getBoundingClientRect(); return { x:r.x+r.width/2-innerWidth/2, y:r.y+r.height/2-innerHeight/2, overflow:document.documentElement.scrollWidth>innerWidth }; });
      check(`${width}: card centered without overflow`, Math.abs(g.x)<1 && Math.abs(g.y)<1 && !g.overflow, g);
      await capture(page, `login-${width}-live`);
    });
    await session({ width, signedIn:true }, async page => {
      await page.goto(`${origin}/ops/orders`); await page.locator('.who-name').waitFor({ state: 'attached' });
      await page.getByRole('heading', { level:1, name:'Đơn hàng', exact:true }).waitFor(); await page.waitForLoadState('networkidle');
      check(`${width}: shared logout Button`, await page.locator('.who-actions .ops-btn').count()===1);
      check(`${width}: named nav groups`, await page.getByRole('group',{name:'Vận hành',exact:true}).count()===1);
      check(`${width}: shared Badge counts`, await page.locator('.side-nav .ops-badge').count()===3);
      check(`${width}: route list preserved`, JSON.stringify(await page.locator('.side-nav a').evaluateAll(els=>els.map(el=>el.getAttribute('href'))))===JSON.stringify(links));
      check(`${width}: active Orders route`, await page.locator('.side-nav a.on[aria-current="page"][href="/ops/orders"]').count()===1);
      check(`${width}: badge values unchanged`, JSON.stringify(await page.locator('.side-nav .ops-badge').allTextContents())===JSON.stringify(['45','2','3']));
      check(`${width}: storefront link preserved`, await page.locator('.who-actions a[href="/"]').count()===1);
      if(width===390) {
        await page.mouse.move(380,800); check('390: collapsed count hidden',!await page.locator('.ops-nav-count').first().isVisible());
        await page.locator('.side').hover(); await page.waitForTimeout(300);
        check('390: expanded rail labels/counts visible',await page.locator('.nav-label').first().isVisible() && await page.locator('.ops-nav-count').first().isVisible());
        await capture(page,'shell-390-expanded-fixture'); await page.mouse.move(380,800);
      } else {
        const g=await page.evaluate(()=>{
          const main=document.querySelector('main'), content=document.querySelector('main .page, main .ops-page'), nav=document.querySelector('.side-nav'), head=document.querySelector('.ops-page-head'), title=document.querySelector('.ops-page-head-copy'), actions=document.querySelector('.ops-page-actions'), active=document.querySelector('.side-nav a.on');
          return {main:main.clientWidth,content:content.clientWidth,bg:getComputedStyle(main).backgroundColor,navOverflow:nav.scrollWidth>nav.clientWidth,overflow:document.documentElement.scrollWidth>innerWidth,right:actions.getBoundingClientRect().left>title.getBoundingClientRect().right,headFits:head.scrollWidth<=head.clientWidth+1,indicator:getComputedStyle(active).boxShadow,activeBg:getComputedStyle(active).backgroundColor};
        });
        check(`${width}: white wide content`,g.bg==='rgb(255, 255, 255)' && g.content>=Math.min(1600,g.main-80),g);
        check(`${width}: title left actions right`,g.right && g.headFits,g);
        check(`${width}: no shell/nav clipping`,!g.navOverflow && !g.overflow,g);
        check(`${width}: teal active indicator`,g.indicator.includes('inset') && g.activeBg==='rgb(232, 248, 242)',g);
        check(`${width}: logout visible`,await page.getByRole('button',{name:'Đăng xuất',exact:true}).isVisible());
      }
      await capture(page,`shell-${width}-fixture`); await page.locator('.side').hover();
      await page.getByRole('button',{name:'Đăng xuất',exact:true}).click(); await page.waitForURL('**/threadropadmin?next=*');
      check(`${width}: logout clears session`,await token(page)===null);
    });
  }
  for(const role of Object.keys(roles)) await session({role,signedIn:true},async page=>{
    await page.goto(`${origin}/ops`); await page.locator('.side-nav a').first().waitFor();
    if (role === 'Listing' && sentinel === 'console') await page.evaluate(() => console.error('OPS_SHELL_CONSOLE_SENTINEL'));
    await routedBody(page, role, `${role}: role home`);
    check(`${role}: role home`,new URL(page.url()).pathname===(role==='Listing'?'/ops/products':'/ops/orders'));
    check(`${role}: role navigation`,JSON.stringify(await page.locator('.side-nav a').evaluateAll(els=>els.map(el=>el.getAttribute('href'))))===JSON.stringify(roles[role]));
  });
  await session({},async page=>{
    await page.goto(`${origin}/ops/orders?status=Shipped&page=2`); await page.locator('#ops-email').waitFor();
    check('Anonymous: next path/query retained',new URL(page.url()).searchParams.get('next')==='/ops/orders?status=Shipped&page=2');
  });
  await session({role:'Listing',signedIn:true},async page=>{
    await page.goto(`${origin}/ops/orders`); await page.waitForURL('**/ops/products'); check('Listing: forbidden path returns home',new URL(page.url()).pathname==='/ops/products');
    await routedBody(page, 'Listing', 'Listing: forbidden path');
  });
  await session({zero:true,signedIn:true},async page=>{
    await page.goto(`${origin}/ops/orders`); await page.locator('.side-nav .ops-badge').first().waitFor();
    check('Zero counts visible and OK tone',JSON.stringify(await page.locator('.side-nav .ops-badge').allTextContents())===JSON.stringify(['0','0','0']) && await page.locator('.side-nav .ops-badge[data-tone="ok"]').count()===2);
  });
  let payload;
  await session({login:async route=>{payload=route.request().postDataJSON();await new Promise(r=>setTimeout(r,600));return fail(route,401,'Email hoặc mật khẩu chưa đúng.');}},async page=>{
    await page.goto(`${origin}/threadropadmin`);await submit(page);
    check('Login: pending disabled',await page.getByRole('button',{name:'Đang kiểm tra…'}).isDisabled());await page.getByRole('alert').waitFor();
    check('Login: clear error plus ARIA',(await page.getByRole('alert').innerText()).includes('Email hoặc mật khẩu chưa đúng.') && await page.locator('#ops-password').getAttribute('aria-describedby')==='ops-auth-error');
    check('Login: unchanged payload',payload.email==='qa@example.test' && payload.password==='synthetic-fixture-password');
    check('Login: retry enabled',await page.getByRole('button',{name:'Đăng nhập quản trị'}).isEnabled());await capture(page,'login-error-1280-fixture');
  });
  await session({login:route=>route.fulfill({json:{token:'fixture-customer',user:user('Customer')}})},async page=>{
    await page.goto(`${origin}/threadropadmin`);await submit(page);await page.getByRole('alert').waitFor();
    check('Login: customer rejected without staff token',(await page.getByRole('alert').innerText()).includes('Chỉ tài khoản nhân sự') && await token(page)===null);
  });
  await session({login:route=>route.fulfill({json:{token:'fixture-staff',user:user('Admin')}})},async page=>{
    await page.goto(`${origin}/threadropadmin?next=${encodeURIComponent('/ops/orders?status=Shipped&page=2')}`);await submit(page);await page.locator('.side-nav').waitFor();
    check('Login: permitted next query used',new URL(page.url()).search==='?status=Shipped&page=2');check('Login: staff token stored',await token(page)==='fixture-staff');
    await routedBody(page, 'Admin', 'Login: permitted next');
  });
  await session({role:'Listing',login:route=>route.fulfill({json:{token:'fixture-listing',user:user('Listing')}})},async page=>{
    await page.goto(`${origin}/threadropadmin?next=/ops/orders`);await submit(page);await page.waitForURL('**/ops/products');check('Login: forbidden next replaced with home',new URL(page.url()).pathname==='/ops/products');
    await routedBody(page, 'Listing', 'Login: forbidden next');
  });
  await session({invite:route=>fail(route,404,'Lời mời đã hết hạn.')},async page=>{
    await page.goto(`${origin}/threadropadmin?invite=synthetic-expired`);await page.getByRole('alert').waitFor();check('Invite: expired error',(await page.getByRole('alert').innerText()).includes('Lời mời đã hết hạn.'));
    await page.getByRole('link',{name:'Quay lại trang đăng nhập'}).click();await page.locator('#ops-email').waitFor();check('Invite: return to login',new URL(page.url()).pathname==='/threadropadmin');
  });
  let accepts=0;
  await session({width:390,role:'Listing',invite:route=>route.fulfill({json:{email:'long.employee.name.for.wrapping@example.test',username:'nhan-vien-kiem-thu-ten-dai',role:'Listing'}}),accept:route=>{accepts++;return accepts===1?fail(route,503,'Chưa thể kích hoạt, vui lòng thử lại.'):route.fulfill({json:{token:'fixture-invited',user:user('Listing')}});}},async page=>{
    await page.goto(`${origin}/threadropadmin?invite=synthetic-invite`);await page.locator('#invite-password').waitFor();
    check('Invite: shared Inputs/Badge',await page.locator('.ops-input > input').count()===2 && await page.locator('.ops-auth-invite .ops-badge').count()===1);await capture(page,'invite-390-fixture');
    check('Invite: long values wrap',await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    const button=page.getByRole('button',{name:'Đặt mật khẩu & vào hệ thống'});
    await page.locator('#invite-password').fill('short');await page.locator('#invite-confirm').fill('short');await button.click();await page.getByRole('alert').waitFor();
    check('Invite: min length before API',(await page.getByRole('alert').innerText()).includes('8 ký tự') && accepts===0);
    await page.locator('#invite-password').fill('synthetic-fixture-password');await page.locator('#invite-confirm').fill('synthetic-different-password');await button.click();
    check('Invite: confirm before API',(await page.getByRole('alert').innerText()).includes('chưa khớp') && accepts===0);
    await page.locator('#invite-confirm').fill('synthetic-fixture-password');await button.click();await page.getByText('Chưa thể kích hoạt, vui lòng thử lại.').waitFor();
    check('Invite: error and retry',accepts===1 && await button.isEnabled());await button.click();await page.waitForURL('**/ops/products');
    check('Invite: staff token and role home',accepts===2 && await token(page)==='fixture-invited');
    await routedBody(page, 'Listing', 'Invite: role home');
  });
  check('No non-auth mutations',mutations.every(m=>['/api/auth/login','/api/auth/accept-invite'].includes(m.path)),mutations);
  const diag=browserDiagnosticsSnapshot();
  check('No page errors',diag.pageErrors.length===0,diag.pageErrors);check('No unexpected request failures',diag.unexpectedRequestFailures.length===0,diag.unexpectedRequestFailures);check('No unexpected HTTP errors',diag.unexpectedHttpErrors.length===0,diag.unexpectedHttpErrors);
  check('No unexpected console errors',diag.unexpectedConsoleErrors.length===0,diag.unexpectedConsoleErrors);
} finally {
  try { await browser.close(); }
  finally {
    await writeFile(`${shots}/diagnostics.json`,JSON.stringify(browserDiagnosticsSnapshot(),null,2));
    await writeFile(`${shots}/results.json`,JSON.stringify(results,null,2));
  }
}
console.log(results.map(r=>`PASS ${r.name}`).join('\n'));console.log(`${results.filter(r=>r.ok).length}/${results.length} PASS`);
