import { mkdir, writeFile } from 'node:fs/promises';
import { installReadRateLimitRetry, launchChromium, preparePageCapture, browserDiagnosticsSnapshot } from './playwright-browser.mjs';
import assert from 'node:assert/strict';
const origin = process.env.STOREFRONT_URL || 'http://localhost:5180';
const phase = process.env.LOA_PHASE || 'before';
const output = new URL(`../../audit/fix/loA/${phase}/`, import.meta.url);
await mkdir(output, { recursive: true });
const browser = await launchChromium({ liveOrigin: origin });
const report = { origin, phase, provenance: phase === 'after' ? 'Isolated SQLite35 fixture API5083, real rebuilt binary + Vite5183, no mocked requests' : 'Existing operator storefront5180; oldAPI5080; JSON fallback', captures: [], ownedPids: [], sampleRequests: [] };
try {
  const session = await browser.newBrowserCDPSession();
  report.ownedPids = (await session.send('SystemInfo.getProcessInfo')).processInfo.map(p => p.id);
  await session.detach();
  for (const width of (phase === 'before' ? [1440, 390] : [1440, 390, 1280, 2560])) {
    const context = await browser.newContext({ viewport: { width, height: 1000 }, reducedMotion: 'reduce' });
    try {
      const page = await context.newPage();
      await installReadRateLimitRetry(page);
      page.on('request', request => { if (request.url().includes('catalog.sample')) report.sampleRequests.push(request.url()); });
      for (const [name, route] of [['shop', '/shop'], ['collections', '/shop?view=collections'], ['home', '/'], ['pdp', '/p/rootbound-lantern']]) {
        const apiResponse = phase === 'after' ? page.waitForResponse(r => new URL(r.url()).pathname === '/api/catalog' && r.status() === 200) : null;
        await page.goto(origin + route);
        if (apiResponse) assert.equal((await (await apiResponse).json()).products.length, 35);
        await page.locator(name === 'home' ? '[data-home-aesthetic]' : name === 'pdp' ? '.store-product-buy h1' : '.store-product-card').first().waitFor();
        const readiness = await preparePageCapture(page);
        const file = `${name}-${width}.png`;
        await page.screenshot({ path: new URL(file, output).pathname.replace(/^\/(\w:)/, '$1'), fullPage: true });
        if (phase === 'after') await page.screenshot({ path: new URL(`${name}-${width}-viewport.png`, output).pathname.replace(/^\/(\w:)/, '$1') });
        report.captures.push({ name, width, file, ...readiness, overflow: await page.evaluate(() => document.documentElement.scrollWidth > innerWidth) });
      }
    } finally { await context.close(); }
  }
  if (phase === 'after') assert.deepEqual(report.sampleRequests, [], 'API-first path must not request bundled sample');
} finally {
  await browser.close();
  report.diagnostics = browserDiagnosticsSnapshot();
  await writeFile(new URL('capture.json', output), JSON.stringify(report, null, 2));
}
console.log(JSON.stringify(report));
