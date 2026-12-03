// Live read-only storefront evidence; separate from injected-error/fixture regression screenshots.
import assert from 'node:assert/strict';
import { mkdir, writeFile, copyFile } from 'node:fs/promises';
import { launchChromium, preparePageCapture } from './playwright-browser.mjs';

const origin = process.env.STORE_ORIGIN || 'http://localhost:5180';
const output = process.env.LOB_EVIDENCE_DIR || '../audit/fix/loB';
await mkdir(output, { recursive: true });
const report = { live: true, origin, cases: [], pageErrors: [], ownedPids: [process.pid] };
for (const [source, dest] of [
  ['../audit/ui/store-cart-settled-390.png', 'original-cart-390.png'],
  ['../audit/ui/store-cart-1440.png', 'original-cart-1440.png'],
  ['../audit/ui/store-checkout-390.png', 'original-checkout-390.png'],
  ['../audit/ui/store-checkout-1440.png', 'original-checkout-1440.png'],
  ['../audit/ui/store-shop-native-1440.png', 'original-shop-1440.png'],
  ['../audit/ui/store-shop-grid-390.png', 'original-shop-390.png'],
  ['../audit/ui/store-home-content-390.png', 'original-home-390.png'],
  ['../audit/ui/store-size-guide-1440.png', 'original-size-guide-1440.png'],
  ['../audit/ui/store-size-guide-390.png', 'original-size-guide-390.png'],
  ['../audit/ops/exceptions-390-viewport.png', 'original-exceptions-live-390.png'],
  ['../audit/ops/exceptions-1440-viewport.png', 'original-exceptions-live-1440.png'],
]) await copyFile(source, `${output}/${dest}`);

const browser = await launchChromium({ liveOrigin: origin });
try {
  const cdp = await browser.newBrowserCDPSession();
  report.ownedPids.push(...(await cdp.send('SystemInfo.getProcessInfo')).processInfo.map(p => p.id));
  await cdp.detach();
  for (const width of [2560, 1440, 1280, 390]) {
    const context = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 1000 } });
    try {
      const page = await context.newPage();
      page.on('pageerror', error => report.pageErrors.push(error.message));
      for (const route of ['bag', 'checkout']) {
        await page.goto(`${origin}/${route}`);
        const empty = page.locator('.store-bag-empty');
        await empty.waitFor({ state: 'attached' });
        await page.waitForTimeout(5000);
        assert.equal(await empty.evaluate(node => {
          for (; node; node = node.parentElement) if (Number(getComputedStyle(node).opacity) !== 1) return false;
          return true;
        }), true);
        await page.screenshot({ path: `${output}/after-live-${route}-${width}.png` });
        report.cases.push({ route, width, emptyVisibleAfter5s: true });
      }
      for (const route of ['shop', '']) {
        await page.goto(`${origin}/${route}`);
        await page.locator('.tr-product-image').first().waitFor();
        const capture = await preparePageCapture(page); // Scroll, decode, and allow rasterization of every image.
        const first = page.locator('.tr-product-image').first();
        await first.scrollIntoViewIfNeeded();
        await page.waitForTimeout(350);
        const metrics = await page.locator('.tr-product-primary').evaluateAll(images => images.map(image => ({
          src: new URL(image.currentSrc).pathname, loaded: image.complete, width: image.naturalWidth,
          opacity: getComputedStyle(image).opacity,
        })));
        assert.ok(metrics.length >= 4);
        assert.ok(metrics.every(image => image.loaded && image.width > 0 && image.opacity === '1'));
        await page.screenshot({ path: `${output}/after-live-${route || 'home'}-grid-${width}.png` });
        await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
        await page.waitForTimeout(200);
        await first.scrollIntoViewIfNeeded();
        await page.waitForTimeout(350);
        await page.screenshot({ path: `${output}/after-live-${route || 'home'}-return-${width}.png` });
        if (!route) {
          await page.locator('.tr-aesthetic-tile').first().scrollIntoViewIfNeeded();
          await page.waitForTimeout(350);
          await page.screenshot({ path: `${output}/after-live-home-aesthetics-${width}.png` });
        }
        report.cases.push({ route: route || 'home', width, capture, images: metrics, scrollAwayAndBack: true });
      }
      await page.goto(`${origin}/p/rootbound-lantern`);
      await page.getByRole('button', { name: 'Size guide', exact: true }).click();
      const dialog = page.getByRole('dialog', { name: 'Size guide' });
      await page.waitForTimeout(500);
      const colors = await dialog.evaluate(node => {
        const head = node.querySelector('.shared-dialog-head'), close = node.querySelector('.ops-dialog-close');
        return { headBackground: getComputedStyle(head).backgroundColor, titleColor: getComputedStyle(head).color, closeColor: getComputedStyle(close).color, closeWidth: close.getBoundingClientRect().width, closeHeight: close.getBoundingClientRect().height };
      });
      await page.screenshot({ path: `${output}/after-live-size-guide-${width}.png` });
      report.cases.push({ route: 'size-guide', width, ...colors });
      await page.keyboard.press('Escape');
      // Check actual route-to-route entry and reduced-motion, not only direct refresh.
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto(`${origin}/shop`);
      await page.locator('a[href="/bag"]').first().click();
      await page.locator('.store-bag-empty').waitFor();
      assert.equal(await page.locator('.store-reveal-pending').count(), 0);
      report.cases.push({ route: 'shop-to-bag', width, reducedMotion: true });
    } finally { await context.close(); }
  }
  assert.deepEqual(report.pageErrors, []);
} finally {
  await browser.close();
  report.browserClosed = true;
  await writeFile(`${output}/live-verification.json`, JSON.stringify(report, null, 2));
}
console.log(`Live evidence saved to ${output}; browser closed.`);
