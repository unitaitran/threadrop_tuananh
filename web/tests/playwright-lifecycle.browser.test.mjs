// Fixture-only HTTP server: exercises runner lifecycle, never contacts storefront/API/DB.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { launchChromium, installReadRateLimitRetry } from './playwright-browser.mjs';

test('capture readiness loads lazy images and resets sticky header to page top', async () => {
  let imageReads = 0;
  const server = createServer((req, res) => {
    if (req.url === '/lazy.svg') {
      imageReads++;
      res.setHeader('Content-Type', 'image/svg+xml');
      res.end('<svg xmlns="http://www.w3.org/2000/svg" width="60" height="60"><rect width="60" height="60" fill="black"/></svg>');
    } else {
      res.setHeader('Content-Type', 'text/html');
      res.end('<!doctype html><style>body{margin:0}header{position:sticky;top:0;height:60px}main{padding-top:6000px}img{width:60px;height:60px}</style><header>Fixture header</header><main><img loading="lazy" src="/lazy.svg" alt="Synthetic fixture"></main>');
    }
  });
  let browser;
  try {
    server.listen(0, '127.0.0.1'); await once(server, 'listening');
    browser = await launchChromium();
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    await page.goto(`http://127.0.0.1:${server.address().port}`);
    assert.equal(imageReads, 0, 'offscreen native lazy image starts unloaded');
    await page.evaluate(() => scrollTo(0, 500));
    const { preparePageCapture } = await import('./playwright-browser.mjs');
    await preparePageCapture(page);
    assert.equal(imageReads, 1);
    assert.deepEqual(await page.evaluate(() => ({ y: scrollY, loaded: [...document.images].every(img => img.complete && img.naturalWidth > 0), headerTop: document.querySelector('header').getBoundingClientRect().top })), { y: 0, loaded: true, headerTop: 0 });
    await context.close();
  } finally {
    try { await browser?.close(); }
    finally { await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())); }
  }
});

test('fixture-only sentinel receives zero forbidden writes and unexpected attempts still fail teardown', { timeout: 60000 }, async () => {
  // Isolate intentional negative diagnostics, not backend traffic: the child
  // verifies the real production guard, diagnostics totals and teardown failure.
  const { stdout } = await promisify(execFile)(process.execPath, [fileURLToPath(new URL('./fixtures/live-safety-probe.mjs', import.meta.url))], {
    env: { ...process.env, BROWSER_DIAGNOSTICS_DIR: '' }, timeout: 45000,
  });
  assert.deepEqual(JSON.parse(stdout.trim()), { fixtureOnly: true, forbiddenWritesReceived: 0, blocked: 13, unexpectedAttempts: 12, bootstrapReceived: true, readReceived: true });
});

test('closing a context drains an in-flight paced read before destroying its browser', async () => {
  let started;
  const requestStarted = new Promise(resolve => { started = resolve; });
  let readFinished = false;
  const server = createServer((req, res) => {
    if (req.url === '/api/slow') {
      started();
      setTimeout(() => { readFinished = true; res.setHeader('Content-Type', 'application/json'); res.end('{}'); }, 250);
    } else {
      res.setHeader('Content-Type', 'text/html');
      res.end('<!doctype html><title>Fixture-only lifecycle</title>');
    }
  });
  let browser;
  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    browser = await launchChromium();
    const context = await browser.newContext();
    const page = await context.newPage();
    await installReadRateLimitRetry(page, { intervalMs: 0 });
    await page.goto(`http://127.0.0.1:${server.address().port}`);
    await page.evaluate(() => { void fetch('/api/slow'); });
    await requestStarted;
    await context.close();
    assert.equal(readFinished, true, 'server read finishes before context close returns');
  } finally {
    try { await browser?.close(); }
    finally { await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())); }
  }
});
