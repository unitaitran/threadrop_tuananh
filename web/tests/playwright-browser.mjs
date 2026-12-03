import { mkdirSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { chromium as playwrightChromium } from 'playwright';

const report = {
  browser: {
    channel: process.env.PLAYWRIGHT_CHANNEL?.trim()
      ? (/^[A-Za-z0-9._-]{1,32}$/.test(process.env.PLAYWRIGHT_CHANNEL.trim()) ? process.env.PLAYWRIGHT_CHANNEL.trim() : 'configured channel')
      : 'bundled Chromium',
    customExecutable: Boolean(process.env.PLAYWRIGHT_EXECUTABLE_PATH?.trim()),
  },
  pages: 0,
  requests: 0,
  responseStatuses: {},
  failedRequests: [],
  errorResponses: [],
  expectedFixtureErrors: [],
  unexpectedHttpErrors: [],
  expectedBlockedRequests: [],
  unexpectedRequestFailures: [],
  rateLimitRetries: [],
  consoleErrors: [],
  pageErrors: [],
  unexpectedMutationAttempts: [],
  expectedMutationBlocks: [],
};
const seenPages = new WeakSet();
const fixturePages = new WeakSet();
const rateLimitPages = new WeakSet();
const blockedBySafety = new WeakSet();
const deliberateFailures = new WeakSet();
const deliberateResponses = new WeakMap();
// Register only the exact request deliberately fault-injected by a fixture.
export function expectRequestFailure(request) { deliberateFailures.add(request); }
export function expectFixtureResponse(request, status) { deliberateResponses.set(request, status); }
const liveGuards = new WeakMap();
const diagnosticDirectory = process.env.BROWSER_DIAGNOSTICS_DIR;
const correlatedStatuses = { 400: 'Bad Request', 401: 'Unauthorized', 500: 'Internal Server Error' };
const resourceStatusMessage = (status, reason) => `Failed to load resource: the server responded with a status of ${status} (${reason})`;

export function resolveBrowserLaunchOptions(env = process.env) {
  const channel = env.PLAYWRIGHT_CHANNEL?.trim();
  const executablePath = env.PLAYWRIGHT_EXECUTABLE_PATH?.trim();
  if (channel && executablePath) throw new Error('Choose only one of PLAYWRIGHT_CHANNEL or PLAYWRIGHT_EXECUTABLE_PATH.');
  return {
    headless: true,
    ...(channel ? { channel } : {}),
    ...(executablePath ? { executablePath } : {}),
  };
}

export function safeRequestUrl(rawUrl) {
  try {
    const url = new URL(rawUrl);
    let path = url.pathname;
    // Decode percent-encoded runs (also nested encoding) before redaction;
    // malformed adjacent escapes must not prevent scrubbing the rest of a path.
    for (let pass = 0; pass < 3; pass++) {
      path = path.replace(/(?:%[0-9A-F]{2})+/gi, value => {
        try { return decodeURIComponent(value); }
        catch { return '[invalid-encoding]'; }
      });
    }
    return `${url.origin}${path.replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[redacted-email]')}`;
  } catch {
    return '[invalid-url]';
  }
}

export function retryAfterDelayMs(value, now = Date.now()) {
  if (value === undefined || value === null || String(value).trim() === '') return null;
  const header = String(value).trim();
  const seconds = Number(header);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.ceil(seconds * 1000);
  const retryAt = Date.parse(header);
  return Number.isFinite(retryAt) ? Math.max(0, retryAt - now) : null;
}

export function sanitizeConsoleMessage(rawMessage) {
  return String(rawMessage)
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [redacted]')
    .replace(/\b(password|token|secret|authorization)\s*[:=]\s*(?:"[^"]*"|'[^']*'|[^\s,;]+)/gi, '$1=[redacted]')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[redacted-email]')
    .replace(/https?:\/\/[^\s"'<>]+/gi, safeRequestUrl)
    .slice(0, 500);
}

function addSample(list, sample) {
  // Preserve exact totals; reports are already scrubbed and scoped to one finite test run.
  list.push(sample);
}

let nextReadAt = 0;
async function paceRead(intervalMs) {
  const slot = Math.max(Date.now(), nextReadAt);
  nextReadAt = slot + intervalMs;
  await new Promise(resolve => setTimeout(resolve, Math.max(0, slot - Date.now())));
}

async function installLiveSafetyGuard(context, { liveOrigin, expectedBlockedMutations = [] }) {
  const origin = new URL(liveOrigin).origin;
  const unexpected = [];
  const blockIfUnsafe = async route => {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method();
    const chat = /^\/api\/(?:chat|sales-chat)(?:\/|$)/.test(url.pathname);
    const read = ['GET', 'HEAD', 'OPTIONS'].includes(method);
    // Exact, same-origin anonymous bootstrap only; never replay arbitrary writes.
    const bootstrap = method === 'POST' && url.origin === origin && url.pathname === '/api/cart/session'
      && !url.search && request.postData()?.trim() === '{}'
      && /^application\/json(?:;|$)/i.test(request.headers()['content-type'] || '');
    if (!chat && (read || bootstrap)) return false;
    const sample = { method, url: safeRequestUrl(request.url()) };
    blockedBySafety.add(request);
    if (url.origin === origin && expectedBlockedMutations.some(item => item.method === method && item.path === url.pathname && !url.search)) {
      report.expectedMutationBlocks.push(sample);
    } else {
      unexpected.push(sample);
      report.unexpectedMutationAttempts.push(sample);
    }
    await route.abort('blockedbyclient');
    return true;
  };
  liveGuards.set(context, { blockIfUnsafe, unexpected });
  // Context scope protects all pages/popups before navigation. Page GET retry
  // invokes the same barrier before route.fetch(), which bypasses other routes.
  await context.route('**/*', async route => {
    if (!await blockIfUnsafe(route)) await route.fallback();
  });
}

export async function installReadRateLimitRetry(page, { maxRetries = 12, fallbackDelayMs = 5000, intervalMs = 1000 } = {}) {
  rateLimitPages.add(page);
  // Local catalog fallback may paint before live GETs complete. Do not navigate
  // away (cancelling paced requests) merely because a heading has appeared.
  if (page.goto) {
    const goto = page.goto.bind(page);
    page.goto = async (...args) => {
      const response = await goto(...args);
      await page.waitForLoadState('networkidle', { timeout: 90000 });
      return response;
    };
  }
  await page.route('**/api/**', async route => {
    const guard = page.context && liveGuards.get(page.context());
    if (guard && await guard.blockIfUnsafe(route)) return;
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() !== 'GET' || !url.pathname.startsWith('/api/')) return route.fallback();
    let retries = 0;
    while (true) {
      await paceRead(intervalMs);
      const response = await route.fetch();
      if (response.status() !== 429 || retries >= maxRetries) return route.fulfill({ response });
      retries++;
      const delayMs = retryAfterDelayMs(response.headers()['retry-after']) ?? fallbackDelayMs * 2 ** (retries - 1);
      nextReadAt = Math.max(nextReadAt, Date.now() + delayMs);
      addSample(report.rateLimitRetries, { method: 'GET', url: safeRequestUrl(request.url()), retry: retries, delayMs });
      await new Promise(resolve => setTimeout(resolve, delayMs));
    }
  });
}

function instrumentPage(page) {
  if (seenPages.has(page)) return;
  seenPages.add(page);
  report.pages++;
  // Pair Chromium's resource console message with one response on THIS page.
  // URL-only run-wide matching would hide an unregistered fault at the same URL.
  // Either event may arrive first; consume both once, using raw URLs internally
  // (query strings/credentials are never written to the diagnostic report).
  const resourceResponses = [], resourceConsoles = [];
  function pairResourceErrors() {
    for (let i = 0; i < resourceConsoles.length;) {
      const index = resourceResponses.findIndex(response => response.url === resourceConsoles[i].url && response.status === resourceConsoles[i].status);
      if (index < 0) { i++; continue; }
      const [response] = resourceResponses.splice(index, 1);
      const [console] = resourceConsoles.splice(i, 1);
      if (response.expected) console.sample.expectedFixtureStatus = response.status;
    }
  }
  const originalRoute = page.route.bind(page);
  page.route = async (...args) => {
    if (!rateLimitPages.has(page) && ['**/*', '**/api/**'].includes(String(args[0]))) fixturePages.add(page);
    return originalRoute(...args);
  };
  page.on('request', () => { report.requests++; });
  page.on('response', response => {
    const status = String(response.status());
    if (correlatedStatuses[response.status()]) {
      resourceResponses.push({ url: response.url(), status: response.status(), expected: deliberateResponses.get(response.request()) === response.status() });
      pairResourceErrors();
    }
    report.responseStatuses[status] = (report.responseStatuses[status] || 0) + 1;
    if (response.status() >= 400) {
      const sample = { status: response.status(), method: response.request().method(), url: safeRequestUrl(response.url()) };
      addSample(report.errorResponses, sample);
      const path = new URL(response.url()).pathname;
      if (deliberateResponses.get(response.request()) === response.status() || (fixturePages.has(page) && ['503', '429'].includes(String(response.status())) && path.startsWith('/api/'))) addSample(report.expectedFixtureErrors, sample);
      else addSample(report.unexpectedHttpErrors, sample);
    }
  });
  page.on('requestfailed', request => {
    const sample = {
      method: request.method(),
      url: safeRequestUrl(request.url()),
      error: sanitizeConsoleMessage(request.failure()?.errorText || 'request failed'),
    };
    addSample(report.failedRequests, sample);
    const requestUrl = new URL(request.url());
    const pageUrl = page.url() ? new URL(page.url()) : null;
    if (deliberateFailures.has(request) || blockedBySafety.has(request) || (requestUrl.pathname.startsWith('/api/chat') && request.method() === 'POST') || (fixturePages.has(page) && pageUrl && requestUrl.origin !== pageUrl.origin)) {
      addSample(report.expectedBlockedRequests, sample);
    } else addSample(report.unexpectedRequestFailures, sample);
  });
  page.on('console', message => {
    if (message.type() !== 'error') return;
    const sample = {
      url: safeRequestUrl(page.url()),
      resourceUrl: safeRequestUrl(message.location().url || page.url()),
      message: sanitizeConsoleMessage(message.text()),
    };
    addSample(report.consoleErrors, sample);
    const status = Object.keys(correlatedStatuses).find(status => message.text() === resourceStatusMessage(status, correlatedStatuses[status]));
    if (status) {
      resourceConsoles.push({ url: message.location().url, status: Number(status), sample });
      pairResourceErrors();
    }
  });
  page.on('pageerror', error => addSample(report.pageErrors, {
    url: safeRequestUrl(page.url()),
    message: sanitizeConsoleMessage(error.message),
  }));
  page.on('close', persistDiagnostics);
}

function instrumentContext(context) {
  const originalClose = context.close.bind(context);
  context.close = async (...args) => {
    // Finish in-flight routes while the context is still alive. This preserves
    // real fetch failures; unlike ignoreErrors it cannot swallow a regression.
    try {
      await Promise.all(context.pages().map(page => page.unrouteAll({ behavior: 'wait' })));
    } finally {
      await originalClose(...args);
    }
    const unexpected = liveGuards.get(context)?.unexpected || [];
    if (unexpected.length) throw new Error(`Unexpected live mutation attempts blocked before dispatch: ${JSON.stringify(unexpected)}`);
  };
  context.on('page', instrumentPage);
  const originalNewPage = context.newPage.bind(context);
  context.newPage = async (...args) => {
    const page = await originalNewPage(...args);
    instrumentPage(page);
    return page;
  };
}

export async function launchChromium(liveSafety) {
  const browser = await playwrightChromium.launch(resolveBrowserLaunchOptions());
  const originalNewContext = browser.newContext.bind(browser);
  browser.newContext = async (options = {}) => {
    const context = await originalNewContext({ ...options, ...(liveSafety ? { serviceWorkers: 'block' } : {}) });
    instrumentContext(context);
    if (liveSafety) await installLiveSafetyGuard(context, liveSafety);
    return context;
  };
  const originalNewPage = browser.newPage.bind(browser);
  browser.newPage = async (...args) => {
    if (liveSafety) {
      const context = await browser.newContext(...args);
      return context.newPage();
    }
    const page = await originalNewPage(...args);
    instrumentPage(page);
    return page;
  };
  return browser;
}

export async function preparePageCapture(page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    const frame = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    for (const image of document.images) {
      if (!image.getClientRects().length) continue;
      image.loading = 'eager';
      image.scrollIntoView({ block: 'center', behavior: 'instant' });
      await image.decode();
      if (!image.complete || !image.naturalWidth) throw new Error('Capture image failed to load');
      await frame(); // Decode is not sufficient: rasterize the offscreen region.
    }
    scrollTo({ top: 0, left: 0, behavior: 'instant' });
    await frame();
  });
  await page.waitForTimeout(250); // Let sticky/scroll-driven header state settle at top.
  return page.evaluate(() => {
    const images = [...document.images].filter(image => image.getClientRects().length);
    if (scrollY !== 0 || images.some(image => !image.complete || !image.naturalWidth)) throw new Error('Capture readiness regressed');
    return { scrollY, visibleImages: images.length, decodedImages: images.filter(image => image.complete && image.naturalWidth > 0).length };
  });
}

export function classifyConsoleErrors(diagnostics) {
  const expected = [], unexpected = [];
  for (const item of diagnostics.consoleErrors) {
    // expectedFixtureErrors contains only responses registered against the exact
    // Request via expectFixtureResponse (except existing page-fixture 429/503).
    // A real/unregistered400/401/500 or application console.error stays unexpected.
    const reasons = { ...correlatedStatuses, 404: 'Not Found', 429: 'Too Many Requests', 503: 'Service Unavailable' };
    const fixture = diagnostics.expectedFixtureErrors.some(error => error.url === item.resourceUrl && reasons[error.status] && (!correlatedStatuses[error.status] || item.expectedFixtureStatus === error.status) && item.message === resourceStatusMessage(error.status, reasons[error.status]));
    const blocked = diagnostics.expectedBlockedRequests.some(error => error.url === item.resourceUrl && item.message === `Failed to load resource: ${error.error}`);
    (fixture || blocked ? expected : unexpected).push(item);
  }
  return { expectedConsoleErrors: expected, unexpectedConsoleErrors: unexpected };
}

export function browserDiagnosticsSnapshot() {
  return structuredClone({ ...report, ...classifyConsoleErrors(report) });
}

// Same aggregate contract as run-tests.mjs; use AFTER browser/context teardown
// so early init-script failures and late request/console events cannot escape.
export function assertBrowserDiagnostics(diagnostics = browserDiagnosticsSnapshot()) {
  const fields = ['pageErrors', 'unexpectedConsoleErrors', 'unexpectedHttpErrors', 'unexpectedRequestFailures', 'unexpectedMutationAttempts'];
  const unexpected = Object.fromEntries(fields.filter(key => diagnostics[key].length).map(key => [key, diagnostics[key]]));
  assert.deepEqual(unexpected, {}, 'Browser diagnostics gate: unexpected page/console/HTTP/request/mutation errors');
}

// Opt-in negative controls used only by affected Ops fixture suites.
export async function injectBrowserDiagnosticSentinel(page) {
  const mode = process.env.OPS_DIAGNOSTICS_SENTINEL;
  if (!mode) return;
  assert(['console', 'page'].includes(mode), 'OPS_DIAGNOSTICS_SENTINEL must be console or page');
  if (mode === 'console') await page.evaluate(() => console.error('OPS_DIAGNOSTICS_CONSOLE_SENTINEL'));
  else {
    const error = page.waitForEvent('pageerror');
    await page.evaluate(() => { setTimeout(() => { throw new Error('OPS_DIAGNOSTICS_PAGE_SENTINEL'); }, 0); });
    await error;
  }
}

function persistDiagnostics() {
  if (!diagnosticDirectory) return;
  mkdirSync(diagnosticDirectory, { recursive: true });
  writeFileSync(`${diagnosticDirectory}/${process.pid}.json`, `${JSON.stringify(browserDiagnosticsSnapshot(), null, 2)}\n`);
}

// Also checkpoint on every page close so a later timeout does not lose earlier evidence.
if (diagnosticDirectory) process.once('beforeExit', persistDiagnostics);
