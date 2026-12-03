import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { launchChromium, preparePageCapture, browserDiagnosticsSnapshot, installReadRateLimitRetry } from './playwright-browser.mjs';
const origin = process.env.STORE_ORIGIN || 'http://localhost:5180';
test('live local catalog: all 35 Preview PDPs switch real White/Black images without publishing', {skip:process.env.RUN_PREVIEW_LIVE !== '1'}, async () => {
  const response = await fetch(`${origin}/api/catalog`);
  assert.equal(response.status,200);
  const catalog = await response.json();
  assert.equal(catalog.products.length,35);
  const browser = await launchChromium({liveOrigin:origin});
  const evidence=process.env.PREVIEW_EVIDENCE_DIR;
  const checked=[];
  try {
    const context=await browser.newContext({viewport:{width:1280,height:1000}});
    const page=await context.newPage();
    await installReadRateLimitRetry(page,{intervalMs:1200});
    for (const p of catalog.products) {
      assert.equal(p.isPreview,true);
      await page.goto(`${origin}/p/${p.slug}`);
      await page.getByRole('heading',{name:p.name,exact:true}).waitFor();
      for (const color of ['White','Black']) {
        await page.getByRole('button',{name:color,exact:true}).click();
        const image=page.locator('.store-product-stage img');
        assert.equal(await image.getAttribute('src'),p.imagesByColor[color]);
        await image.evaluate(async img => {await img.decode(); if(!img.naturalWidth) throw new Error('Missing color mockup');});
        checked.push({slug:p.slug,color,url:p.imagesByColor[color]});
      }
      assert.equal(await page.getByRole('button',{name:'Add to bag',exact:true}).isDisabled(),true);
      await page.waitForLoadState('networkidle');
    }
    for (const width of [2560,390]) {
      await page.setViewportSize({width,height:1000});
      await page.goto(`${origin}/p/${catalog.products[0].slug}`);
      for (const color of ['White','Black']) {
        await page.getByRole('button',{name:color,exact:true}).click();
        await preparePageCapture(page);
        if(evidence) {await mkdir(`${evidence}/screenshots`,{recursive:true});await page.screenshot({path:`${evidence}/screenshots/pdp-${color.toLowerCase()}-${width}-live.png`,fullPage:true});}
      }
      await page.waitForLoadState('networkidle');
    }
    await context.close();
  } finally {await browser.close();}
  const diagnostics=browserDiagnosticsSnapshot();
  assert.deepEqual(diagnostics.pageErrors,[]);
  assert.deepEqual(diagnostics.unexpectedHttpErrors,[]);
  assert.deepEqual(diagnostics.unexpectedRequestFailures,[]);
  assert.deepEqual(diagnostics.unexpectedConsoleErrors,[]);
  assert.deepEqual(diagnostics.unexpectedMutationAttempts,[]);
  assert.equal(checked.length,70);
  if(evidence) await writeFile(`${evidence}/live-pdp-verification.json`,JSON.stringify({checked,diagnostics},null,2));
});
