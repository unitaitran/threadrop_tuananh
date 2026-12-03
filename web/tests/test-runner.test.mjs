import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

// Fixture-only: run the real runner over synthetic tests, never storefront/API.
for (const shouldFail of [false, true]) {
  test(`piped runner reports exact counts and ${shouldFail ? 'failure' : 'success'} exit status`, async () => {
    const root = await mkdtemp(join(tmpdir(), 'threadrop-runner-'));
    try {
      await mkdir(join(root, 'scripts'));
      await mkdir(join(root, 'tests'));
      await copyFile(new URL('../scripts/run-tests.mjs', import.meta.url), join(root, 'scripts/run-tests.mjs'));
      await writeFile(join(root, 'tests/synthetic.test.mjs'), `
import test from 'node:test';
import assert from 'node:assert/strict';
test('synthetic pass', () => assert.ok(true));
test('synthetic result', () => assert.equal(${shouldFail}, false));
test.skip('synthetic optional', () => {});
`);
      await mkdir(join(root, 'src/store'), { recursive: true });
      await writeFile(join(root, 'src/store/catalog.test.mjs'), "import test from 'node:test'; test('source regression is discovered', () => {});\n");
      const evidence = join(root, 'reports');
      const env = { ...process.env, BROWSER_EVIDENCE_DIR: evidence, FORCE_COLOR: '0', NODE_DISABLE_COLORS: '1' };
      // Child is a separate test run, not a nested node:test worker.
      delete env.NODE_TEST_CONTEXT;
      // Explicit pipes reproduce CI/non-TTY output on Node 20 and newer runtimes.
      const result = spawnSync(process.execPath, ['scripts/run-tests.mjs', 'unit'], {
        cwd: root, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 30_000,
      });
      assert.ifError(result.error);
      assert.equal(result.signal, null);
      assert.equal(result.status, shouldFail ? 1 : 0, result.stdout + result.stderr);
      const runs = await readdir(evidence);
      assert.equal(runs.length, 1);
      const report = JSON.parse(await readFile(join(evidence, runs[0], 'summary.json'), 'utf8'));
      assert.deepEqual(report.counts, { tests: 4, passed: shouldFail ? 2 : 3, failed: shouldFail ? 1 : 0, skipped: 1 });
      assert.equal(report.exitCode, result.status);
      assert.equal(report.status, shouldFail ? 'failed' : 'passed');
      assert.deepEqual(report.testFiles, ['src/store/catalog.test.mjs', 'synthetic.test.mjs']);
      assert.deepEqual(report.liveSuites, []);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
}
