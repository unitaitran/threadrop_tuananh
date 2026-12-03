import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { launchChromium, browserDiagnosticsSnapshot } from './playwright-browser.mjs';

const origin = process.env.STORE_ORIGIN || 'http://localhost:5180';
test('commerce display remains selectable while mixed eligibility guards dynamic and legacy bag actions', {skip:!process.env.PREVIEW_EVIDENCE_DIR}, async () => {
  const dir = process.env.PREVIEW_EVIDENCE_DIR;
  const original = JSON.parse(await readFile(`${dir}/snapshot/published-detail.json`,'utf8'));
  const catalog = JSON.parse(await readFile(`${dir}/snapshot/published-catalog.json`,'utf8'));
  const browser = await launchChromium();
  try {
    // Deliberate eligibility/legacy shape fixtures, not live supplier data or publication.
    for (const legacy of [false,true]) {
      const product = structuredClone(original);
      product.variants.forEach(v => {
        v.printable = v.color === 'White' && v.ageGroup === 'Adult' && v.size === 'S';
        if (v.color === 'Black') v.price = 49;
      });
      if (legacy) {
        product.options = [];
        product.blanks = [product.blanks[0]];
        product.variants.forEach(v => {v.blankId=product.blanks[0].id; delete v.optionValues;});
      }
      const context = await browser.newContext({viewport:{width:1280,height:1000}});
      const page = await context.newPage();
      let cartWrites=0;
      await page.route('**/api/**',route => {
        const path = new URL(route.request().url()).pathname;
        if (route.request().method() !== 'GET' && /^\/api\/cart\/(items|quote)/.test(path)) cartWrites++;
        return route.fulfill({json:path==='/api/catalog' ? catalog : path===`/api/products/${product.slug}` ? product : []});
      });
      const unavailable = product.variants.find(v=>v.color==='Black' && v.ageGroup==='Youth' && v.size==='M');
      await page.goto(`${origin}/p/${product.slug}?variant=${unavailable.id}`);
      await page.getByRole('heading',{name:product.name,exact:true}).waitFor();
      for (const name of ['Black','Youth','M']) assert.equal(await page.getByRole('button',{name,exact:true}).getAttribute('aria-pressed'),'true');
      assert.equal(await page.locator('.store-product-price').textContent(),'$49.00');
      assert.equal(await page.locator('.store-product-cta').isDisabled(),true);
      await page.getByRole('button',{name:'White',exact:true}).click();
      await page.getByRole('button',{name:'Adult',exact:true}).click();
      const small = page.getByRole('button',{name:'S',exact:true});
      if(await small.getAttribute('aria-pressed')!=='true') await small.click();
      assert.equal(await page.locator('.store-product-cta').isDisabled(),false);
      assert.match(await page.locator('.store-product-cta').textContent(),/Add to bag/);
      await page.getByRole('button',{name:'Black',exact:true}).click();
      assert.equal(await page.locator('.store-product-cta').isDisabled(),true);
      // Check the handler as well as disabled markup; an ineligible variant must not be submitted.
      await page.locator('.store-product-cta').evaluate(button=>{button.disabled=false;button.click();});
      await page.waitForLoadState('networkidle');
      assert.equal(cartWrites,0);
      await context.close();
    }
  } finally {await browser.close();}
  const diagnostics=browserDiagnosticsSnapshot();
  for(const key of ['pageErrors','unexpectedHttpErrors','unexpectedRequestFailures','unexpectedConsoleErrors']) assert.deepEqual(diagnostics[key],[]);
});
