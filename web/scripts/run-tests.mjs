import { spawn } from 'node:child_process';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const webRoot = fileURLToPath(new URL('../', import.meta.url));
const testsRoot = join(webRoot, 'tests');
const mode = process.argv[2] || 'all';
if (!['all', 'browser', 'unit'].includes(mode)) {
  console.error('Usage: node scripts/run-tests.mjs [all|browser|unit]');
  process.exit(2);
}

const sourceTestsRoot = join(webRoot, 'src', 'store');
const sourceTests = mode === 'browser' ? [] : (await readdir(sourceTestsRoot, { withFileTypes: true }).catch(error => {
  if (error.code === 'ENOENT') return [];
  throw error;
})).filter(entry => entry.isFile() && entry.name.endsWith('.test.mjs')).map(entry => `src/store/${entry.name}`);
const testFiles = [...sourceTests, ...(await readdir(testsRoot, { withFileTypes: true }))
  .filter(entry => entry.isFile() && entry.name.endsWith('.test.mjs'))
  .map(entry => entry.name)
  .filter(name => mode === 'browser' ? name.endsWith('.browser.test.mjs') : mode === 'unit' ? !name.endsWith('.browser.test.mjs') : true)]
  .sort();

if (!testFiles.length) {
  console.error(`No tests found for mode: ${mode}`);
  process.exit(1);
}

const env = { ...process.env };
const evidenceBase = resolve(env.BROWSER_EVIDENCE_DIR || join(webRoot, 'test-results', 'browser'));
const runId = `${new Date().toISOString().replace(/[:.]/g, '-')}-${process.pid}`;
const evidenceRoot = join(evidenceBase, runId);
const diagnosticsRoot = join(evidenceRoot, 'diagnostics');
const liveOrigin = env.STOREFRONT_URL || env.STORE_ORIGIN || 'http://localhost:5180';
if (mode !== 'unit') {
  if (env.RUN_OPS_SNAPSHOT_TEST !== '1') delete env.OPS_SNAPSHOT;
  env.BROWSER_EVIDENCE_DIR = evidenceRoot;
  env.BROWSER_DIAGNOSTICS_DIR = diagnosticsRoot;
  env.STOREFRONT_URL ||= liveOrigin;
  env.STORE_ORIGIN ||= liveOrigin;
  env.BAG_EVIDENCE_DIR ||= join(evidenceRoot, 'fixture-bag');
  env.HOME_EVIDENCE_DIR ||= join(evidenceRoot, 'fixture-home');
  env.DROP_EVIDENCE_DIR ||= join(evidenceRoot, 'live-drop01');
  env.PDP_CHAT_EVIDENCE_DIR ||= join(evidenceRoot, 'live-pdp-chat');
  env.TRACK_EVIDENCE_DIR ||= join(evidenceRoot, 'track-rate-limit');
  await mkdir(diagnosticsRoot, { recursive: true });
}

// Pin the reporter: older supported Node versions default to TAP under pipes.
const args = ['--test', '--test-reporter=spec', '--test-concurrency=1', ...testFiles.map(name => name.startsWith('src/') ? name : `tests/${name}`)];
let output = '';
let exitCode = 1;
try {
  exitCode = await new Promise((resolveExit, reject) => {
    const child = spawn(process.execPath, args, { cwd: webRoot, env, stdio: ['inherit', 'pipe', 'pipe'] });
    for (const [stream, destination] of [[child.stdout, process.stdout], [child.stderr, process.stderr]]) {
      stream.on('data', chunk => {
        output += chunk.toString();
        destination.write(chunk);
      });
    }
    child.once('error', reject);
    child.once('close', (code, signal) => resolveExit(code ?? (signal ? 1 : 0)));
    const forwardSignal = signal => { if (!child.killed) child.kill(signal); };
    process.once('SIGINT', () => forwardSignal('SIGINT'));
    process.once('SIGTERM', () => forwardSignal('SIGTERM'));
  });
} catch (error) {
  console.error(`Test runner failed: ${error.message}`);
}

function summaryCount(label) {
  const matches = [...output.matchAll(new RegExp(`ℹ\\s+${label}\\s+(\\d+)`, 'g'))];
  return matches.length ? Number(matches.at(-1)[1]) : null;
}

function safeOrigin(rawOrigin) {
  try { return new URL(rawOrigin).origin; }
  catch { return 'configured origin omitted'; }
}

async function listFiles(directory, extension) {
  try {
    const entries = await readdir(directory, { withFileTypes: true });
    const results = [];
    for (const entry of entries) {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) results.push(...await listFiles(path, extension));
      else if (entry.isFile() && entry.name.endsWith(extension)) results.push(path);
    }
    return results;
  } catch {
    return [];
  }
}

const fixtureSuites = testFiles.filter(name => ['bag.browser.test.mjs', 'home.browser.test.mjs', 'home-config.browser.test.mjs', 'catalog-ops.browser.test.mjs', 'playwright-lifecycle.browser.test.mjs', 'track-rate-limit.browser.test.mjs'].includes(name));
const liveSuites = testFiles.filter(name => ['catalog-public.browser.test.mjs', 'drop01.browser.test.mjs', 'pdp-chat.browser.test.mjs'].includes(name));
const diagnosticsFiles = mode === 'unit' ? [] : await listFiles(diagnosticsRoot, '.json');
const diagnostics = [];
for (const file of diagnosticsFiles) {
  try { diagnostics.push(JSON.parse(await readFile(file, 'utf8'))); }
  catch { /* Leave malformed per-process output visible via its filename in the summary. */ }
}
const screenshots = mode === 'unit' ? [] : (await listFiles(evidenceRoot, '.png')).map(file => relative(evidenceRoot, file).replaceAll('\\', '/')).sort();
const configuredChannel = env.PLAYWRIGHT_CHANNEL?.trim() || '';
// A rendering assertion can pass via local fallback despite live HTTP failures.
// Keep those failures visible and fail the run rather than reporting false green.
const unexpectedDiagnostics = diagnostics.reduce((count, item) => count + item.pageErrors.length + item.unexpectedHttpErrors.length + item.unexpectedRequestFailures.length + item.unexpectedConsoleErrors.length + item.unexpectedMutationAttempts.length, 0);
if (unexpectedDiagnostics) exitCode = 1;
const safeChannel = configuredChannel && /^[A-Za-z0-9._-]{1,32}$/.test(configuredChannel) ? configuredChannel : configuredChannel ? 'configured channel' : null;
const report = {
  mode,
  status: exitCode === 0 ? 'passed' : 'failed',
  exitCode,
  counts: {
    tests: summaryCount('tests'),
    passed: summaryCount('pass'),
    failed: summaryCount('fail'),
    skipped: summaryCount('skipped'),
  },
  browser: {
    selection: safeChannel || (env.PLAYWRIGHT_EXECUTABLE_PATH?.trim() ? 'custom executable' : 'bundled Chromium'),
    channel: safeChannel,
    customExecutable: Boolean(env.PLAYWRIGHT_EXECUTABLE_PATH?.trim()),
  },
  liveOrigin: mode === 'unit' ? null : safeOrigin(liveOrigin),
  fixtureSuites,
  liveSuites,
  safety: {
    fixtureSuitesUseStubbedApiAndDoNotModifyLiveDb: true,
    liveSuitesReadExistingStorefrontAndRejectCommerceOrChatWrites: true,
    noOrderPaymentOrPaidLlmRequestsAreIntended: true,
  },
  browserDiagnostics: {
    processReports: diagnosticsFiles.map(file => relative(evidenceRoot, file).replaceAll('\\', '/')).sort(),
    consoleErrors: diagnostics.reduce((count, item) => count + item.consoleErrors.length, 0),
    expectedConsoleErrors: diagnostics.reduce((count, item) => count + item.expectedConsoleErrors.length, 0),
    unexpectedConsoleErrors: diagnostics.reduce((count, item) => count + item.unexpectedConsoleErrors.length, 0),
    pageErrors: diagnostics.reduce((count, item) => count + item.pageErrors.length, 0),
    failedRequests: diagnostics.reduce((count, item) => count + item.failedRequests.length, 0),
    errorResponses: diagnostics.reduce((count, item) => count + item.errorResponses.length, 0),
    expectedFixtureErrors: diagnostics.reduce((count, item) => count + item.expectedFixtureErrors.length, 0),
    unexpectedHttpErrors: diagnostics.reduce((count, item) => count + item.unexpectedHttpErrors.length, 0),
    expectedBlockedRequests: diagnostics.reduce((count, item) => count + item.expectedBlockedRequests.length, 0),
    unexpectedRequestFailures: diagnostics.reduce((count, item) => count + item.unexpectedRequestFailures.length, 0),
    rateLimitRetries: diagnostics.reduce((count, item) => count + item.rateLimitRetries.length, 0),
    unexpectedMutationAttempts: diagnostics.reduce((count, item) => count + item.unexpectedMutationAttempts.length, 0),
    expectedMutationBlocks: diagnostics.reduce((count, item) => count + item.expectedMutationBlocks.length, 0),
    perProcess: diagnostics,
  },
  screenshots,
  testFiles,
};
await mkdir(evidenceRoot, { recursive: true });
await writeFile(join(evidenceRoot, 'summary.json'), `${JSON.stringify(report, null, 2)}\n`);
const markdown = [
  '# Threadrop regression run',
  '',
  `- Status: ${report.status} (exit ${report.exitCode})`,
  `- Tests: ${report.counts.tests ?? 'not parsed'} total; ${report.counts.passed ?? '—'} passed; ${report.counts.failed ?? '—'} failed; ${report.counts.skipped ?? '—'} skipped`,
  `- Browser: ${report.browser.selection}`,
  `- Live origin: ${report.liveOrigin || 'not used'}`,
  `- Fixture suites: ${fixtureSuites.join(', ') || 'none'}`,
  `- Live suites: ${liveSuites.join(', ') || 'none'}`,
  `- Browser diagnostics: ${report.browserDiagnostics.consoleErrors} console errors (${report.browserDiagnostics.expectedConsoleErrors} expected fixture/blocked-resource, ${report.browserDiagnostics.unexpectedConsoleErrors} unexpected), ${report.browserDiagnostics.pageErrors} uncaught page errors`,
  `- Network: ${report.browserDiagnostics.unexpectedHttpErrors} unexpected HTTP errors; ${report.browserDiagnostics.expectedFixtureErrors} expected fixture errors; ${report.browserDiagnostics.unexpectedRequestFailures} unexpected request failures; ${report.browserDiagnostics.expectedBlockedRequests} expected blocked requests; ${report.browserDiagnostics.rateLimitRetries} read-only 429 retries`,
  `- Screenshots: ${screenshots.length} PNG files (see summary.json for paths)`,
  '- Detail reports: per-process JSON under diagnostics/; URLs omit query strings, and console samples redact emails and credential-like values.',
  `- Safety: context guard blocks live mutations before dispatch; ${report.browserDiagnostics.unexpectedMutationAttempts} unexpected attempts (fail gate), ${report.browserDiagnostics.expectedMutationBlocks} explicitly expected dialog bootstrap blocks. Only same-origin POST /api/cart/session with empty JSON is allowed. Fixtures never touch the live DB.`,
  '',
].join('\n');
await writeFile(join(evidenceRoot, 'summary.md'), markdown);
if (mode !== 'unit') console.log(`Browser/test report: ${relative(webRoot, join(evidenceRoot, 'summary.md')).replaceAll('\\', '/')}`);
process.exitCode = exitCode;
