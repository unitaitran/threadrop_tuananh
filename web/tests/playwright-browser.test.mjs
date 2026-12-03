import test from 'node:test';
import assert from 'node:assert/strict';
import { assertBrowserDiagnostics, classifyConsoleErrors, installReadRateLimitRetry, resolveBrowserLaunchOptions, retryAfterDelayMs, safeRequestUrl, sanitizeConsoleMessage } from './playwright-browser.mjs';

test('defaults to bundled Chromium for clean installs', () => {
  assert.deepEqual(resolveBrowserLaunchOptions({}), { headless: true });
});

test('selects an installed browser through a shared channel setting', () => {
  assert.deepEqual(resolveBrowserLaunchOptions({ PLAYWRIGHT_CHANNEL: 'msedge' }), { headless: true, channel: 'msedge' });
});

test('supports a custom browser executable without requiring a module path', () => {
  assert.deepEqual(resolveBrowserLaunchOptions({ PLAYWRIGHT_EXECUTABLE_PATH: 'C:/Browsers/chrome.exe' }), {
    headless: true,
    executablePath: 'C:/Browsers/chrome.exe',
  });
});

test('rejects conflicting channel and executable selections', () => {
  assert.throws(() => resolveBrowserLaunchOptions({ PLAYWRIGHT_CHANNEL: 'msedge', PLAYWRIGHT_EXECUTABLE_PATH: 'C:/chrome.exe' }), /choose only one/i);
});

test('network report URLs omit query and fragment data', () => {
  assert.equal(safeRequestUrl('https://shop.example.test/api/cart?email=customer%40example.test#private'), 'https://shop.example.test/api/cart');
});

test('network report scrubs synthetic plain and encoded path emails', () => {
  for (const email of ['alice@example.test', 'alice%40example.test', 'alice%2540example.test', '%61lice%40example%2Etest', 'alice%2Btag%40example.test']) {
    assert.equal(safeRequestUrl(`https://shop.example.test/api/customer/${email}?token=synthetic#private`), 'https://shop.example.test/api/customer/[redacted-email]');
  }
  assert.doesNotMatch(safeRequestUrl('https://shop.example.test/%ZZ/alice%40example.test'), /alice|example\.test\/.*alice/i);
});

test('console report redacts credentials and email addresses', () => {
  const message = sanitizeConsoleMessage('Bearer abc.def token=private user@example.test');
  assert.doesNotMatch(message, /abc\.def|private|user@example\.test/);
  assert.match(message, /\[redacted\]/);
});

test('Retry-After delay accepts delta seconds and HTTP dates', () => {
  const now = Date.parse('2026-11-28T14:00:00.000Z');
  assert.equal(retryAfterDelayMs('2', now), 2000);
  assert.equal(retryAfterDelayMs('Sat, 28 Nov 2026 14:00:05 GMT', now), 5000);
});

test('Retry-After delay returns null for malformed headers', () => {
  assert.equal(retryAfterDelayMs('soon', 0), null);
  assert.equal(retryAfterDelayMs(undefined, 0), null);
});

test('read retry preserves live response, retries 429 only, and never replays writes', async () => {
  let handle, fetches = 0, fulfilled, fallbacks = 0;
  const page = { route: async (_pattern, callback) => { handle = callback; } };
  await installReadRateLimitRetry(page, { intervalMs: 0 });
  const ok = { status: () => 200 };
  const route = {
    request: () => ({ method: () => 'GET', url: () => 'http://localhost/api/products' }),
    fetch: async () => ++fetches === 1 ? { status: () => 429, headers: () => ({ 'retry-after': '0' }) } : ok,
    fulfill: async response => { fulfilled = response.response; },
    fallback: async () => { fallbacks++; },
  };
  await handle(route);
  assert.equal(fetches, 2);
  assert.equal(fulfilled, ok);
  route.request = () => ({ method: () => 'POST', url: () => 'http://localhost/api/orders' });
  await handle(route);
  assert.equal(fetches, 2);
  assert.equal(fallbacks, 1);
});

test('exhausted 429 retries remain visible instead of becoming a fake success', async () => {
  let handle, fetches = 0, fulfilled;
  await installReadRateLimitRetry({ route: async (_pattern, callback) => { handle = callback; } }, { intervalMs: 0, maxRetries: 2 });
  const limited = { status: () => 429, headers: () => ({ 'retry-after': '0' }) };
  await handle({
    request: () => ({ method: () => 'GET', url: () => 'http://localhost/api/products' }),
    fetch: async () => { fetches++; return limited; },
    fulfill: async response => { fulfilled = response.response; },
  });
  assert.equal(fetches, 3);
  assert.equal(fulfilled.status(), 429);
});

test('console classification only expects exact fixture or deliberately blocked resources', () => {
  const fixture = { resourceUrl: 'http://localhost/api/cart', message: 'Failed to load resource: the server responded with a status of 503 (Service Unavailable)' };
  const blocked = { resourceUrl: 'http://localhost/api/chat', message: 'Failed to load resource: net::ERR_FAILED' };
  const bug = { resourceUrl: 'http://localhost/api/products', message: 'Failed to load resource: the server responded with a status of 500 (Internal Server Error)' };
  const limited = { resourceUrl: 'http://localhost/api/track', message: 'Failed to load resource: the server responded with a status of 429 (Too Many Requests)' };
  const missing = { resourceUrl: 'http://localhost/api/track', message: 'Failed to load resource: the server responded with a status of 404 (Not Found)' };
  const wrongMessage = { ...missing, message: 'Uncaught TypeError in fixture application' };
  const result = classifyConsoleErrors({ consoleErrors: [fixture, blocked, bug, limited, missing, wrongMessage], expectedFixtureErrors: [{ status: 503, url: fixture.resourceUrl }, { status: 429, url: limited.resourceUrl }, { status: 404, url: missing.resourceUrl }], expectedBlockedRequests: [{ url: blocked.resourceUrl, error: 'net::ERR_FAILED' }] });
  assert.deepEqual(result.expectedConsoleErrors, [fixture, blocked, limited, missing]);
  assert.deepEqual(result.unexpectedConsoleErrors, [bug, wrongMessage]);
});

test('registered400/500 resource errors require exact event correlation, not a URL allowlist', () => {
  for (const [status, reason] of [[400, 'Bad Request'], [500, 'Internal Server Error']]) {
    const injected = { resourceUrl: 'http://localhost/api/admin/orders/9001', message: `Failed to load resource: the server responded with a status of ${status} (${reason})`, expectedFixtureStatus: status };
    const sameUrlUnregistered = { ...injected, expectedFixtureStatus: undefined };
    const wrongStatus = { ...injected, expectedFixtureStatus: status === 400 ? 500 : 400 };
    const typeError = { ...injected, message: 'TypeError: detail fixture render crashed' };
    const diagnostics = { consoleErrors: [injected, sameUrlUnregistered, wrongStatus, typeError], expectedFixtureErrors: [{ status, url: injected.resourceUrl }], expectedBlockedRequests: [] };
    assert.deepEqual(classifyConsoleErrors(diagnostics).expectedConsoleErrors, [injected]);
    assert.deepEqual(classifyConsoleErrors(diagnostics).unexpectedConsoleErrors, [sameUrlUnregistered, wrongStatus, typeError]);
    assert.deepEqual(classifyConsoleErrors({ ...diagnostics, expectedFixtureErrors: [] }).unexpectedConsoleErrors, diagnostics.consoleErrors);
  }
});

test('shared diagnostics gate rejects every aggregate dimension, including early page errors', () => {
  const keys = ['pageErrors', 'unexpectedConsoleErrors', 'unexpectedHttpErrors', 'unexpectedRequestFailures', 'unexpectedMutationAttempts'];
  const clean = Object.fromEntries(keys.map(key => [key, []]));
  assert.doesNotThrow(() => assertBrowserDiagnostics(clean));
  for (const key of keys) {
    assert.throws(() => assertBrowserDiagnostics({ ...clean, [key]: [{ message: `sentinel:${key}` }] }), error => {
      assert.match(error.message, /Browser diagnostics gate/);
      assert.deepEqual(Object.keys(error.actual), [key]);
      return true;
    });
  }
});

test('only registered auth401 resource failures are expected, never auth console/TypeError or other requests', () => {
  const injected = { resourceUrl: 'http://localhost/api/auth/login', message: 'Failed to load resource: the server responded with a status of 401 (Unauthorized)', expectedFixtureStatus: 401 };
  const unregistered = { ...injected, resourceUrl: 'http://localhost/api/auth/me' };
  const sameUrlUnregistered = { ...injected, expectedFixtureStatus: undefined };
  const renderBug = { ...injected, message: 'TypeError: q.data is not iterable' };
  const otherStatus = { ...injected, message: 'Failed to load resource: the server responded with a status of 500 (Internal Server Error)' };
  const diag = { consoleErrors: [injected, unregistered, sameUrlUnregistered, renderBug, otherStatus], expectedFixtureErrors: [{ status: 401, method: 'POST', url: injected.resourceUrl }], expectedBlockedRequests: [] };
  assert.deepEqual(classifyConsoleErrors(diag).expectedConsoleErrors, [injected]);
  assert.deepEqual(classifyConsoleErrors(diag).unexpectedConsoleErrors, [unregistered, sameUrlUnregistered, renderBug, otherStatus]);
  assert.deepEqual(classifyConsoleErrors({ ...diag, expectedFixtureErrors: [] }).unexpectedConsoleErrors, diag.consoleErrors);
});
