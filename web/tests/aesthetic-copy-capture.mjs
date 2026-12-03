import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { launchChromium, installReadRateLimitRetry, preparePageCapture, browserDiagnosticsSnapshot } from './playwright-browser.mjs';

const origin = process.env.STOREFRONT_URL || 'http://localhost:5180';
const output = new URL('../../audit/aesthetic-datasets/', import.meta.url);
await mkdir(output, { recursive: true });
const browser = await launchChromium({ liveOrigin: origin });
const report = { origin, source: 'Real running storefront/API/PostgreSQL; no API mock', ownedPids: [], captures: [] };
try {
  const cdp = await browser.newBrowserCDPSession();
  report.ownedPids = (await cdp.send('SystemInfo.getProcessInfo')).processInfo.map(p => p.id);
  await cdp.detach();
  for (const width of [390, 1280, 2560]) {
    const context = await browser.newContext({ viewport: { width, height: 1000 }, reducedMotion: 'reduce' });
    try {
      const page = await context.newPage();
      await installReadRateLimitRetry(page);
      const payload = page.waitForResponse(r => new URL(r.url()).pathname === '/api/home' && r.status() === 200);
      await page.goto(origin);
      const home = await (await payload).json();
      const first = home.banners.find(b => b.id === 1);
      assert.equal(first.kicker, 'Dark / Cute / Grunge / Y2K / Anime-inspired');
      await page.getByText(first.kicker, { exact: true }).first().waitFor();
      // Stop auto-rotation at the real first slide, without modifying its copy.
      const firstDot = page.getByRole('button', { name: /(?:slide|banner) 1/i });
      if (await firstDot.count()) await firstDot.first().click();
      const readiness = await preparePageCapture(page);
      const text = await page.locator('body').innerText();
      assert.doesNotMatch(text, /sneakers?|\bshoes?\b|\bkicks\b|giày/i);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
      const file = `home-${width}.png`;
      await page.screenshot({ path: fileURLToPath(new URL(file, output)), fullPage: true });
      await page.screenshot({ path: fileURLToPath(new URL(`home-${width}-viewport.png`, output)) });
      report.captures.push({ width, file, readiness, firstBanner: first, shoeMentions: false, horizontalOverflow: false });
    } finally { await context.close(); }
  }
} finally {
  await browser.close();
  report.diagnostics = browserDiagnosticsSnapshot();
  await writeFile(new URL('capture.json', output), JSON.stringify(report, null, 2));
}
assert.deepEqual(report.diagnostics.pageErrors, []);
console.log(JSON.stringify(report));
