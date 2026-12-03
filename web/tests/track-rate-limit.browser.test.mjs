// Fixture-only regression for SF-14: /track shows friendly copy on 429, disables the
// submit button, and counts down using Retry-After. No live storefront or DB traffic.
import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'
import { launchChromium, expectFixtureResponse } from './playwright-browser.mjs'

const output = process.env.TRACK_EVIDENCE_DIR
const root = fileURLToPath(new URL('../', import.meta.url))
let server, browser, origin
const report = { fixtureOnly: true, cases: [], pageErrors: [], unexpectedRequests: [] }

const RATE_LIMIT_COPY = 'Too many attempts. Please wait a few seconds and try again.'
const RAW_COPY = 'You are moving too fast'

before(async () => {
  if (output) await mkdir(output, { recursive: true })
  server = await createServer({ root, server: { host: '127.0.0.1', port: 0, strictPort: true, proxy: {} } })
  await server.listen()
  origin = `http://127.0.0.1:${server.httpServer.address().port}`
  report.port = server.httpServer.address().port
  browser = await launchChromium()
})
after(async () => {
  try { await browser?.close() } finally { await server?.close() }
  if (output) await writeFile(`${output}/report.json`, JSON.stringify(report, null, 2))
})

// Server-shaped 429: Retry-After header plus the exact raw sentence the API used to return.
const rateLimited = () => ({
  status: 429,
  headers: { 'content-type': 'application/problem+json', 'retry-after': '3' },
  body: JSON.stringify({
    status: 429, title: 'RATE_LIMIT_EXCEEDED',
    detail: 'You are moving too fast, Please wait a few seconds before trying again.',
    instance: '/api/track', retryAfterSeconds: 3,
  }),
})

async function openTrack(route) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  const page = await context.newPage()
  page.on('pageerror', e => report.pageErrors.push(e.message))
  let trackHits = 0
  await page.route('**/*', async r => {
    const req = r.request(), url = new URL(req.url())
    if (url.origin !== origin) return r.abort()
    if (!url.pathname.startsWith('/api/')) return r.continue()
    if (url.pathname === '/api/track' && req.method() === 'POST') {
      trackHits++
      expectFixtureResponse(req, 404);
      return route(r, trackHits)
    }
    if (url.pathname === '/api/settings/public') return r.fulfill({ json: { shopName: 'Threadrop', chatEnabled: false, statusLabels: {} } })
    if (url.pathname === '/api/filters') return r.fulfill({ json: { aesthetics: [] } })
    if (url.pathname === '/api/collections') return r.fulfill({ json: [] })
    // Cart bootstrap is the only write the storefront makes on load.
    if (url.pathname === '/api/cart/session' && req.method() === 'POST') return r.fulfill({ json: { token: 'fixture-cart' } })
    if (url.pathname === '/api/cart' && req.method() === 'GET') return r.fulfill({ json: { version: 0, lines: [] } })
    if (req.method() !== 'GET') report.unexpectedRequests.push(`${req.method()} ${url.pathname}`)
    return r.fulfill({ json: {} })
  })
  return { context, page, hits: () => trackHits }
}

// Scope to the /track main so the Home newsletter input (also labelled "Email") can't collide.
const form = page => page.locator('#store-main')
const submit = page => form(page).getByRole('button', { name: /Find my order|Try again in|Searching/ })
async function fillLookup(page, code) {
  await form(page).getByRole('textbox', { name: 'Order number', exact: true }).fill(code)
  await form(page).getByRole('textbox', { name: 'Email', exact: true }).fill('fixture@example.com')
}

test('429 on /track shows friendly copy, hides the raw server sentence, and disables submit', async () => {
  const { context, page } = await openTrack(r => r.fulfill(rateLimited()))
  await page.goto(`${origin}/track`)
  await submit(page).waitFor()
  assert.equal(await submit(page).isDisabled(), false, 'submit must be enabled before any attempt')

  await fillLookup(page, 'TD1')
  await submit(page).click()

  const alert = form(page).locator('[role="alert"]')
  await alert.waitFor()
  const text = await alert.innerText()
  assert.equal(text.trim(), RATE_LIMIT_COPY)
  assert.doesNotMatch(text, /moving too fast/i, 'raw API sentence must not reach the page')
  assert.equal(await page.getByText(RAW_COPY, { exact: false }).count(), 0)
  assert.equal(await page.locator('.store-toast').count(), 0, 'no duplicate toast: /track renders its own notice')

  assert.equal(await submit(page).isDisabled(), true, 'submit must be disabled while waiting')
  // Assert the countdown numerically: the CSS uppercases the label, so compare the parsed seconds.
  const label = await submit(page).innerText()
  assert.match(label.trim(), /^TRY AGAIN IN \d+S$/i)
  const seconds = Number(label.match(/(\d+)\s*S/i)[1])
  assert.ok(seconds >= 1 && seconds <= 3, `countdown must start within Retry-After (got ${seconds}s)`)

  if (output) await page.screenshot({ path: `${output}/1440-track-429.png`, fullPage: true })
  report.cases.push({ name: '429', alert: text, button: await submit(page).innerText(), disabled: await submit(page).isDisabled() })
  await context.close()
})

test('submit unlocks itself once the Retry-After window passes, without another request', async () => {
  const { context, page, hits } = await openTrack(r => r.fulfill(rateLimited()))
  await page.goto(`${origin}/track`)
  await fillLookup(page, 'TD1')
  await submit(page).click()
  await page.waitForFunction(() => /TRY AGAIN IN \d+S/i.test(document.querySelector('#store-main button')?.textContent ?? ''))
  assert.equal(hits(), 1)

  const unlocked = form(page).getByRole('button', { name: 'Find my order' })
  await unlocked.waitFor({ timeout: 10_000 })
  assert.equal(await unlocked.isDisabled(), false)
  assert.equal(hits(), 1, 'unlocking must not fire another lookup')

  if (output) await page.screenshot({ path: `${output}/1440-track-429-unlocked.png`, fullPage: true })
  report.cases.push({ name: 'unlock', button: await unlocked.innerText(), hits: hits() })
  await context.close()
})

test('a 429 does not re-arm the cooldown from background polling', async () => {
  const { context, page, hits } = await openTrack(r => r.fulfill(rateLimited()))
  await page.goto(`${origin}/track`)
  await fillLookup(page, 'TD1')
  await submit(page).click()
  await page.waitForFunction(() => /TRY AGAIN IN \d+S/i.test(document.querySelector('#store-main button')?.textContent ?? ''))
  const first = hits()
  // Wait past the unlock, then keep the tab open to prove the 30s poll is suppressed.
  const unlocked = form(page).getByRole('button', { name: 'Find my order' })
  await unlocked.waitFor({ timeout: 10_000 })
  await page.waitForTimeout(4000)
  assert.equal(hits(), first, 'retryInterval must stay off while the query sits in a 429 error state')
  await context.close()
})

test('a non-429 error keeps its own message and leaves submit usable', async () => {
  const { context, page } = await openTrack(r => r.fulfill({
    status: 404, headers: { 'content-type': 'application/problem+json' },
    body: JSON.stringify({ status: 404, title: 'Order not found', detail: "We couldn't find that order." }),
  }))
  await page.goto(`${origin}/track`)
  await fillLookup(page, 'ZZ999')
  await submit(page).click()

  const alert = form(page).locator('[role="alert"]')
  await alert.waitFor()
  const text = await alert.innerText()
  assert.match(text, /couldn't find that order/i)
  assert.doesNotMatch(text, /Too many attempts/i, '404 must not be rewritten as a rate-limit message')
  const button = form(page).getByRole('button', { name: 'Find my order' })
  assert.equal(await button.isDisabled(), false, '404 must not lock the form')

  report.cases.push({ name: '404', alert: text, disabled: await button.isDisabled() })
  await context.close()
})
