// Fixture-only sentinel backend. Never contacts the app, real DB, payment or LLM.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { launchChromium, installReadRateLimitRetry, browserDiagnosticsSnapshot } from '../playwright-browser.mjs';

const received = [];
const server = createServer((req, res) => {
  received.push(`${req.method} ${req.url}`);
  res.setHeader('Content-Type', req.url === '/' ? 'text/html' : 'application/json');
  res.end(req.url === '/' ? '<!doctype html><title>Fixture-only safety sentinel</title>' : '{}');
});
let browser;
try {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  browser = await launchChromium({ liveOrigin: origin, expectedBlockedMutations: [{ method: 'POST', path: '/api/chat' }] });
  const context = await browser.newContext();
  const page = await context.newPage();
  await installReadRateLimitRetry(page, { intervalMs: 0 });
  await page.goto(origin);
  const results = await page.evaluate(async () => {
    const probes = [
      ['GET', '/api/products'], ['POST', '/api/cart/session'],
      ['POST', '/api/orders'], ['POST', '/api/cart/lines'], ['POST', '/api/payments/checkout'],
      ['POST', '/api/chat'], ['PUT', '/api/chat/synthetic/context'], ['POST', '/api/sales-chat/synthetic/messages'],
      ['DELETE', '/api/products/synthetic'], ['PATCH', '/unexpected-mutation'],
      ['POST', '/api/cart/session?unsafe=1'], ['PUT', '/api/cart/session'],
      ['POST', '/api/cart/session', '{"unexpected":true}'],
      ['POST', '/api/cart/session/', '{}'],
    ];
    return Promise.all(probes.map(async ([method, path, body = '{}']) => {
      try { await fetch(path, { method, ...(method === 'GET' ? {} : { headers: { 'Content-Type': 'application/json' }, body }) }); return `${method} ${path}`; }
      catch { return 'blocked'; }
    }));
  });
  // A second page must inherit the context guard before its first navigation.
  const second = await context.newPage();
  await second.goto(origin);
  await second.evaluate(() => fetch('/api/orders', { method: 'POST' }).catch(() => {}));
  assert.deepEqual(received.filter(entry => !['GET /', 'GET /favicon.ico', 'GET /api/products', 'POST /api/cart/session'].includes(entry)), [], 'backend receives ZERO forbidden writes');
  assert.ok(received.includes('GET /api/products'));
  assert.ok(received.includes('POST /api/cart/session'));
  assert.equal(results.filter(value => value === 'blocked').length, 12);
  await assert.rejects(context.close(), /unexpected live mutation/i, 'blocked unexpected attempts still fail the suite at teardown');
  const diagnostics = browserDiagnosticsSnapshot();
  assert.equal(diagnostics.unexpectedMutationAttempts.length, 12);
  assert.equal(diagnostics.expectedMutationBlocks.length, 1);
  console.log(JSON.stringify({ fixtureOnly: true, forbiddenWritesReceived: 0, blocked: 13, unexpectedAttempts: 12, bootstrapReceived: true, readReceived: true }));
} finally {
  try { await browser?.close(); }
  finally { await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())); }
}
