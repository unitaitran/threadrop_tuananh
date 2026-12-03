## Clean install and browser regression suite

Run from the repository root:

```bash
cd web
npm ci
npx playwright install chromium
npm run build
npm run lint
npm test
```

`npm test` runs `web/tests/*.test.mjs` plus all four `web/src/store/*.test.mjs` regression files sequentially. `npm run test:unit` includes the source-store tests without a browser or storefront server; `npm run test:browser` excludes source-store unit files and runs browser suites. Browser tests use the bundled Chromium installed above by default. To use an installed Edge instead, set `PLAYWRIGHT_CHANNEL=msedge` for the command (PowerShell: `$env:PLAYWRIGHT_CHANNEL = 'msedge'; npm test`; POSIX shell: `PLAYWRIGHT_CHANNEL=msedge npm test`). `PLAYWRIGHT_EXECUTABLE_PATH` can select a custom browser executable instead; do not set it together with `PLAYWRIGHT_CHANNEL`. No external or profile-specific Playwright module path is needed.

The live suites reuse the existing storefront at `http://localhost:5180` by default; start it separately if needed. They never start or stop the shared Vite/API services. Fixture suites stub API traffic and only the Bag/Home fixture suites start ephemeral Vite servers, which are closed in teardown. Browser screenshots, sanitized console/network diagnostics, per-suite JSON, and the combined `summary.md`/`summary.json` are written under a unique run folder in `web/test-results/browser/` (ignored by git). Set `BROWSER_EVIDENCE_DIR` to choose a different parent output directory.

| Suite | Data source | Side effects |
| --- | --- | --- |
| `playwright-lifecycle.browser.test.mjs` | Fixture-only ephemeral native HTTP server | Verifies in-flight read teardown without storefront/API/DB access |
| `bag.browser.test.mjs` | Fixture-only local API | No real cart/order/payment calls; only synthetic local fixture traffic |
| `track-rate-limit.browser.test.mjs` | Fixture-only local API (stubbed `POST /api/track`) | No storefront/DB access; proves the 429 copy, disabled submit, Retry-After countdown and that 429 is not re-armed by polling |
| `home.browser.test.mjs`, `home-config.browser.test.mjs` | Fixture API; local catalog/assets or mocked storefront responses | No live DB writes |
| `catalog-ops.browser.test.mjs` | Optional local catalog snapshot replay; all API responses are stubbed | No authenticated session or live DB writes; skipped by default; opt in with `RUN_OPS_SNAPSHOT_TEST=1` and a prepared `OPS_SNAPSHOT` |
| `catalog-public.browser.test.mjs` | Real HTTP storefront (default port 5180); `/api/catalog` first, JSON fallback only on outage/invalid response | Checks all 35 source previews and filters; blocks commerce writes |
| `drop01.browser.test.mjs` | Live read-only storefront at port 5180 | Rejects commerce writes; preview purchase is disabled |
| `pdp-chat.browser.test.mjs` | Live read-only PDP at port 5180 | Chat API is aborted; no messages, orders, payments, or paid LLM calls |

All live contexts are created with `launchChromium({ liveOrigin })`: the shared context route is installed before navigation and blocks non-GET/HEAD/OPTIONS requests before dispatch, across pages/popups and external origins. Service workers are disabled so they cannot bypass routing. The sole write allowlist is same-origin `POST /api/cart/session` with no query and an empty JSON object body (`{}`); other bodies, methods, trailing paths and endpoints are blocked. Chat/sales-chat endpoints are blocked even for reads. The PDP dialog suite explicitly expects only a blocked `POST /api/chat` (no conversation reaches the backend); any other attempted mutation is recorded and fails context teardown plus the combined diagnostic gate. Existing commerce observers/assertions remain in place. Do not add page routes that fulfill/fetch mutations around this barrier.

`playwright-lifecycle.browser.test.mjs` runs a fixture-only sentinel probe in an isolated subprocess: real HTTP reads/anonymous bootstrap pass, while orders, cart-lines, payments, chat/LLM and other mutations must reach the backend ZERO times. It also asserts unexpected attempts fail teardown and diagnostics count them. The intentionally negative probe has its own diagnostics scope, not the real live-run error totals; it never contacts the storefront or real DB.

Live Home/Shop/PDP evidence uses `preparePageCapture`: scroll each image-bearing region, decode/check natural dimensions, wait two animation frames for rasterization, reset scroll top and settle the sticky header before full-page capture. Drop01 adds viewport pairs to distinguish screenshot artifacts from actual layout problems. Capture readiness metrics are included in the live reports. URLs drop query/hash and scrub plain/percent-encoded path emails, covered with synthetic values only.

The combined report lists fixture vs live suites, exact test/error counts, screenshots, console errors, and network results separated into expected fixture failures/blocked requests and unexpected errors. The runner pins Node's `spec` reporter so numeric totals remain portable when stdout is piped (including Node 20); `test-runner.test.mjs` runs the real runner against fixture-only synthetic pass/fail/skip cases and asserts exact JSON counts and process exit status. Run that isolated regression on another installed runtime with `<node-executable> --test tests/test-runner.test.mjs` (no storefront, browser or dependencies needed). This reporter check does not certify the entire suite on Node 20: the pre-existing TypeScript import/runtime contract is tracked separately in `t_5c0f8f16`. The runner exits nonzero for unexpected HTTP/console/request failures or uncaught page errors even when DOM assertions pass via the local catalog fallback. Expected console errors must match an actual deliberately failed fixture/blocked resource URL and message, not a blanket console ignore.

Live read-only API GETs are paced at one request per second per test process (files run sequentially, leaving headroom under the default 120/minute IP limit). HTTP 429 retries honor `Retry-After`, up to 12 retries; exhausted responses are still reported as errors, never fabricated successes. Navigation waits for network idle and teardown drains routes with `behavior: 'wait'` before closing contexts, avoiding requests outliving their browser. Allow roughly 10–15 minutes for the full live crawl; do not run concurrent crawls against the same IP. The all-preview live test has a 10-minute budget. Diagnostics checkpoint on page close as well as process exit. URLs omit query strings; console samples redact emails and credential-like values.

On Windows, an existing Vite process can lock native modules and make `npm ci` fail with `EPERM`. Do not kill shared Vite/API services: validate `npm ci` in a fresh checkout/copy without `node_modules`, `dist`, `test-results`, or `screenshots`, then point the live suites at the existing port 5180. Install a Playwright browser once (`npx playwright install chromium`) or select installed Edge as above. `npm run build` includes the TypeScript check (`tsc -b`); there is no separate `typecheck` script.

# PDP chat occlusion regression

Run against the existing storefront/API (defaults to `http://localhost:5180`):

```bash
PLAYWRIGHT_CHANNEL=msedge PDP_CHAT_EVIDENCE_DIR=<output-directory> node --test tests/pdp-chat.browser.test.mjs
```

The 14 tests cover two current CSV preview PDPs × their approved first color × 390/1280/1440/2560px, Shop at the same four widths, Shop loading/failed-read fallback/empty search, and unchanged Home floating chat placement. Shop sweeps visible product-image geometry below the sticky header and checks click/keyboard opening, Minimize/Escape and focus return. The failed-read case is an isolated GET fixture; the existing sample-catalog fallback is preserved (no standalone catalog error screen is introduced). They sweep text-line geometry through About/artwork, related products and footer; hit-test the artwork link; check disabled purchase, colors, Tab/Enter/Space/Escape, composer focus, focus return and expanded dialog bounds. Evidence includes real viewport About/related/footer/dialog screenshots, full-page captures from scroll top and owned browser PIDs. All chat requests are aborted (the real dialog shows its unavailable state); no chat messages are sent. Browsing no longer bootstraps a cart session; commerce mutations fail the suite. Browser contexts and the owned browser close in teardown; no server is started.

# Lazy cart, error SEO, and print contracts

`cart-session.browser.test.mjs` mounts the real auth/cart providers in StrictMode on an isolated Vite fixture. Fresh browsing, focus, refresh, clear and empty legacy restore must issue no cart requests. First explicit add shares one in-flight session creation, later adds reuse it, a saved cart is read, and an expired capability is discarded without creating a replacement on mount. A nonempty explicit legacy restore is an add operation, not automatic migration. The safety guard's historical empty-session allowlist is compatibility coverage, not evidence that browsing should use it.

`notfound.browser.test.mjs` verifies an unknown route and a product API404 render a native h1 with `robots=noindex`, then checks client-side navigation back to Shop removes the error-only directive. Set `NOTFOUND_EVIDENCE_DIR` to capture2560/1280/390. The SPA document still returns200; this patch uses the requested noindex alternative, not server-rendered404 status.

`drop01-print.test.mjs` and `scripts/test_drop01_print.py` preserve the old20-design/40-file private-print contract using `scripts/fixtures/drop01-v3-print-catalog.json`, archived verbatim from `d6db4e1`. The35 current approved designs are a different, mockup-only handoff and must not inherit those print mappings or become orderable. Existing mapping/color/commerce/duplicate assertions remain; Python also validates all40 real PNGs and metadata successfully with:

```bash
python scripts/map_drop01_print.py --catalog scripts/fixtures/drop01-v3-print-catalog.json
```

Run that command from the repository root. It is read-only; the production verifier/install workflow and private artwork are unchanged. Running the legacy verifier against the current35 catalog intentionally fails closed instead of fabricating production print paths.

# Bag browser regression

Run from `web/` with Node and a Playwright installation (including Chromium):

```bash
node --test tests/bag.browser.test.mjs
```

The shared browser launcher defaults to bundled Chromium; set `PLAYWRIGHT_CHANNEL=msedge` to use installed Edge instead. The runner sets `BAG_EVIDENCE_DIR` and saves PNGs plus a JSON report automatically.

The suite starts an owned, ephemeral Vite server and closes it and Chromium in the teardown. All `/api/*` requests are intercepted; external requests are blocked. Only synthetic GET cart and POST quote fixtures are allowed. Unexpected endpoints, commerce mutations and page errors fail the safety test. It does not validate live DB, orders or payments.

Coverage at 2560, 1280 and 390px (34 tests): initial load failure vs empty, Retry to empty/populated, pending/failed Retry without a false empty state, retained loaded lines after refresh failure, and preserved legacy/session localStorage. Focus refresh and Retry → client-route `/track` → Back `/bag` each hold the GET pending, assert no empty copy/CTA, then resolve to empty, populated or error. The provider retains its last error until an action succeeds, so these guards survive Bag remounts without changing the public cart contract.
