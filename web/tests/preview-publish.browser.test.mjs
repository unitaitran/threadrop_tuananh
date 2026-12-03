import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { launchChromium, preparePageCapture, browserDiagnosticsSnapshot } from './playwright-browser.mjs';
const origin = process.env.STORE_ORIGIN || 'http://localhost:5180';
test('Preview publish enters commerce PDP with configured options and no purchase eligibility (isolated HTTP replay)', { skip: !process.env.PREVIEW_EVIDENCE_DIR }, async () => {
  const dir = process.env.PREVIEW_EVIDENCE_DIR;
  const load = async name => JSON.parse(await readFile(`${dir}/snapshot/${name}.json`, 'utf8'));
  const rows = await load('rows'), details = await load('details'), catalog = await load('catalog');
  // Captured from actual publish HTTP responses on an isolated DB, not inferred Preview data.
  const publishedCatalog = await load('published-catalog'), publishedDetail = await load('published-detail');
  assert.equal(publishedDetail.id, rows[0].id);
  assert.equal(publishedDetail.variants.length, 20);
  assert.ok(publishedDetail.variants.every(v => !v.printable && v.price === 33));
  const refs = Object.fromEntries(await Promise.all(['blanks','suppliers','collections'].map(async name => [name, await load(name)])));
  const browser = await launchChromium();
  const cases = [];
  try {
    for (const width of [2560,1280,390]) {
      const context = await browser.newContext({ viewport:{width,height:1000} });
      await context.addInitScript(() => { if(location.protocol.startsWith('http')) localStorage.setItem('tr_token','fixture-only'); });
      const page = await context.newPage();
      const errors = []; page.on('pageerror', e => errors.push(e.message));
      let publishes = 0, saves = 0, publicReads = 0, cartWrites = 0;
      let publicCatalog = catalog;
      const current = structuredClone(details);
      await page.route('**/api/**', async route => {
        const path = new URL(route.request().url()).pathname;
        let data = [];
        if (path === '/api/auth/me') data = {id:1,name:'Preview QA · isolated API fixture',role:'Admin'};
        else if (path === '/api/admin/meta') data = {orders:0,exceptions:0,inbox:0,suppliers:[]};
        else if (path === '/api/admin/products') data = rows;
        else if (path === '/api/catalog') data = publicCatalog;
        else if (path === `/api/products/${publishedDetail.slug}`) {
          publicReads++;
          assert.equal(publishes, 1, 'commerce detail is only requested after publish');
          data = publishedDetail;
        } else if (/^\/api\/cart\/(items|quote)/.test(path) && route.request().method() !== 'GET') {
          cartWrites++;
          return route.fulfill({status:400,json:{title:'Unprintable fixture must not be purchased'}});
        }
        else if (path.match(/^\/api\/admin\/(blanks|suppliers|collections)$/)) data = refs[path.split('/').at(-1)];
        else if (path.match(/^\/api\/admin\/products\/\d+\/publish$/)) {
          publishes++; const id = path.split('/').at(-2); current[id].isPreview = false; current[id].isVisible = true;
          assert.equal(Number(id), publishedDetail.id, 'only the explicitly confirmed design is published');
          publicCatalog = publishedCatalog;
          return route.fulfill({status:204});
        } else if (path.match(/^\/api\/admin\/products\/\d+$/)) {
          const id = path.split('/').at(-1);
          if (route.request().method() === 'PUT') { saves++; current[id] = {...current[id], ...route.request().postDataJSON()}; data = {id:Number(id)}; }
          else data = current[id];
        }
        return route.fulfill({json:data});
      });
      const shot = async name => {
        await page.evaluate(async () => { await document.fonts.ready; await Promise.all([...document.images].map(i => {i.loading='eager'; return i.decode().catch(()=>{});})); });
        await page.waitForTimeout(350);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),false);
        await mkdir(`${dir}/screenshots`,{recursive:true});
        if (!name.includes('confirm')) await preparePageCapture(page);
        await page.screenshot({path:`${dir}/screenshots/${name}-${width}-api-fixture.png`,fullPage:!name.includes('confirm')});
      };
      await page.goto(`${origin}/ops/products`);
      await page.getByRole('table',{name:'Danh sách sản phẩm',exact:true}).waitFor();
      assert.equal(await page.locator('tbody tr').count(),35);
      await shot('list');
      for (const row of width === 2560 ? rows : [rows[0]]) {
        await page.goto(`${origin}/ops/products`);
        await page.locator(`tbody td:first-child a[href="/ops/products/${row.id}"]`).click();
        await page.getByRole('heading',{name:'Thông tin sản phẩm',exact:true}).waitFor();
        assert.match(page.url(), new RegExp(`/ops/products/${row.id}$`));
        assert.equal(await page.getByRole('button',{name:'Phát hành',exact:true}).count(),1);
      }
      const p = rows[0];
      await page.goto(`${origin}/ops/products/${p.id}`);
      await page.getByRole('heading',{name:'Thông tin sản phẩm',exact:true}).waitFor();
      await shot('detail');
      await page.getByRole('button',{name:'Phát hành',exact:true}).click();
      await page.getByRole('dialog').waitFor();
      assert.equal(publishes,0);
      const rect = await page.locator('.ops-modal-bg').evaluate(e => {const r=e.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height};});
      assert.deepEqual(rect,{x:0,y:0,w:width,h:1000});
      await shot('publish-confirm');
      await page.getByRole('button',{name:'Huỷ',exact:true}).click();
      assert.equal(publishes,0);
      await page.getByLabel('Tên sản phẩm',{exact:true}).fill('Edited preview');
      await page.getByLabel(/^Mô tả ngắn/).fill('Edited description');
      for (const input of await page.getByTitle('Đặt giá cho cả nhóm',{exact:true}).all()) {
        await input.fill('33');
        await page.getByLabel('Tên sản phẩm',{exact:true}).click();
      }
      await page.getByLabel('Tên sản phẩm',{exact:true}).click();
      await page.locator('.pe-media .pe-m').first().click();
      await page.getByLabel('Mô tả ảnh',{exact:true}).fill('Edited image');
      await page.getByRole('button',{name:'Xong',exact:true}).click();
      assert.equal(await page.getByRole('button',{name:'Phát hành',exact:true}).isDisabled(),true);
      await page.getByRole('button',{name:'Lưu',exact:true}).click();
      await page.waitForFunction(() => [...document.querySelectorAll('button')].find(b=>b.textContent==='Lưu')?.disabled);
      assert.equal(saves,1);
      assert.equal(current[p.id].description,'Edited description');
      assert.ok(current[p.id].variants.every(v => v.price === 33));
      await page.getByRole('button',{name:'Phát hành',exact:true}).click();
      await page.getByRole('dialog').getByRole('button',{name:'Phát hành',exact:true}).click();
      await page.getByRole('dialog').waitFor({state:'hidden'});
      assert.equal(publishes,1);
      assert.equal(await page.getByRole('button',{name:'Phát hành',exact:true}).count(),0);
      assert.equal(Object.values(current).filter(p => p.isPreview).length,34);
      await page.goto(`${origin}/p/${p.slug}`);
      await page.getByRole('heading',{name:'Edited preview',exact:true}).waitFor();
      assert.ok(publicReads > 0, 'published route must load commerce detail, not the old Preview branch');
      assert.equal(await page.locator('.store-product-price').textContent(),'$33.00');
      assert.equal(await page.locator('.store-product-cta').isDisabled(),true);
      await page.getByRole('button',{name:'White',exact:true}).click();
      await page.getByRole('button',{name:'Adult',exact:true}).click();
      const sizes = page.locator('.store-product-sizes button');
      assert.deepEqual(await sizes.allTextContents(),['XS','S','M','L','XL','2XL','3XL']);
      await page.getByRole('button',{name:'XS',exact:true}).click();
      assert.equal(await page.locator('.store-product-cta').isDisabled(),true);
      await page.getByRole('button',{name:'Youth',exact:true}).click();
      assert.equal(await page.getByRole('button',{name:'XS',exact:true}).count(),0);
      assert.deepEqual(await sizes.allTextContents(),['S','M','L']);
      await page.getByRole('button',{name:'S',exact:true}).click();
      assert.equal(await page.locator('.store-product-cta').isDisabled(),true);
      await shot('published-youth');
      await page.getByRole('button',{name:'Adult',exact:true}).click();
      const img = page.locator('.store-product-stage img');
      assert.ok((await img.getAttribute('src')).includes('_mockup_'));
      assert.ok(!(await img.getAttribute('src')).includes('_black_'));
      await shot('pdp-white');
      await page.getByRole('button',{name:'Black',exact:true}).click();
      assert.ok((await img.getAttribute('src')).includes('_black_mockup_'));
      const colorOption = page.locator('.store-product-option').filter({has:page.getByRole('button',{name:'Black',exact:true})});
      assert.match(await colorOption.locator('legend').textContent(),/Black/);
      assert.equal(await page.getByRole('button',{name:'Black',exact:true}).getAttribute('aria-pressed'),'true');
      await shot('pdp-black');
      await page.getByRole('button',{name:'View image 1 (White)',exact:true}).click();
      assert.match(await colorOption.locator('legend').textContent(),/White/);
      assert.ok(!(await img.getAttribute('src')).includes('_black_'));
      await page.getByRole('button',{name:'View image 2 (Black)',exact:true}).click();
      assert.match(await colorOption.locator('legend').textContent(),/Black/);
      assert.ok((await img.getAttribute('src')).includes('_black_mockup_'));
      assert.equal(await page.locator('.store-product-cta').isDisabled(),true);
      let combinations = 0;
      for (const variant of publishedDetail.variants) {
        for (const value of [variant.color,variant.ageGroup,variant.size]) {
          const button = page.getByRole('button',{name:value,exact:true});
          if (await button.getAttribute('aria-pressed') !== 'true') await button.click();
          assert.equal(await button.getAttribute('aria-pressed'),'true');
        }
        assert.equal(await page.locator('.store-product-price').textContent(),'$33.00');
        assert.equal(await page.locator('.store-product-cta').isDisabled(),true);
        assert.equal(await img.getAttribute('src'),publishedDetail.images.find(i=>i.color===variant.color).url);
        combinations++;
      }
      assert.equal(combinations,20);
      assert.equal(cartWrites,0);
      assert.equal(publishes,1);
      cases.push({width,publicReads,publishes,saves,combinations,cartWrites,remainingPreviews:Object.values(current).filter(p=>p.isPreview).length});
      assert.deepEqual(errors,[]);
      await context.close();
    }
  } finally { await browser.close(); }
  const diagnostics = browserDiagnosticsSnapshot();
  assert.deepEqual(diagnostics.pageErrors,[]);
  assert.deepEqual(diagnostics.unexpectedHttpErrors,[]);
  assert.deepEqual(diagnostics.unexpectedRequestFailures,[]);
  assert.deepEqual(diagnostics.unexpectedConsoleErrors,[]);
  await writeFile(`${dir}/published-browser-verification.json`,JSON.stringify({source:'isolated authenticated .NET HTTP snapshots replayed in browser; not live publication',cases,diagnostics},null,2));
});
