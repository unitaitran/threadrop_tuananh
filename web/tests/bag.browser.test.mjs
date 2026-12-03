// Executed by the shared runner; API traffic is fulfilled locally with fixture-only cart data.
import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'
import { launchChromium } from './playwright-browser.mjs'

const output = process.env.BAG_EVIDENCE_DIR
const root = fileURLToPath(new URL('../', import.meta.url))
const catalog = JSON.parse(await readFile(new URL('../src/store/catalog.sample.json', import.meta.url), 'utf8'))
let server, browser, origin
const report = { fixtureOnly: true, cases: [], pageErrors: [], unexpectedRequests: [], mutations: [], ownedPids: [] }
const legacy = JSON.stringify({ lines: [{ variantId: 99, qty: 2 }] })
const line = { variantId: 11, qty: 1 }
const quote = {
  lines: [{ ...line, slug: 'night-bloom-tee', productName: 'Night Bloom Tee', blank: 'Classic tee', blankKind: 'Tee', color: 'Black', colorHex: '#171717', size: 'M', ageGroup: 'Adult', sku: 'FIXTURE-11', unitPrice: 32, lineTotal: 32, available: true }],
  subtotal: 32, discount: 0, shippingMethod: 'Standard', shipping: 5, taxRate: 0, tax: 0, total: 37,
  shippingOptions: [{ method: 'Standard', fee: 5, arrives: 'Dec 8–12' }], arrives: 'Dec 8–12',
}

before(async () => {
  if (output) await mkdir(output, { recursive: true })
  server = await createServer({ root, server: { host: '127.0.0.1', port: 0, strictPort: true, proxy: {} } })
  await server.listen()
  origin = `http://127.0.0.1:${server.httpServer.address().port}`
  report.port = server.httpServer.address().port
  report.ownedPids.push(process.pid)
  browser = await launchChromium()
  const cdp = await browser.newBrowserCDPSession()
  report.ownedPids.push(...(await cdp.send('SystemInfo.getProcessInfo')).processInfo.map(p => p.id))
  await cdp.detach()
})
after(async () => {
  try { await browser?.close() } finally { await server?.close() }
  if (output) await writeFile(`${output}/report.json`, JSON.stringify(report, null, 2))
})

async function setup(width, initial = 'error') {
  const context = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 1000 } })
  await context.addInitScript(({ legacy, fixtureOrigin }) => {
    if (location.origin !== fixtureOrigin) return;
    try {
      localStorage.setItem('tr_server_cart:guest', 'fixture-only-session');
      localStorage.setItem('tr_cart', legacy);
    } catch {
      // Opaque/about:blank documents intentionally have no storage permission.
    }
  }, { legacy, fixtureOrigin: origin })
  const page = await context.newPage()
  page.on('pageerror', e => report.pageErrors.push(e.message))
  let state = initial
  let held = null
  let gets = 0
  await page.route('**/*', async route => {
    const req = route.request(), url = new URL(req.url())
    if (url.origin !== origin) return route.abort()
    if (!url.pathname.startsWith('/api/')) return route.continue()
    const path = url.pathname
    const json = data => route.fulfill({ status: 200, json: data })
    if (path === '/api/cart' && req.method() === 'GET') {
      gets++
      if (state === 'held') await new Promise(resolve => { held = resolve })
      if (state === 'error') return route.fulfill({ status: 503, json: { title: 'Bag unavailable', detail: 'Your bag could not be loaded. Please try again.' } })
      return json({ version: 1, lines: state === 'populated' ? [line] : [] })
    }
    if (path === '/api/cart/quote' && req.method() === 'POST') {
      assert.deepEqual(req.postDataJSON().lines, [line])
      return json(quote)
    }
    if (path === '/api/settings/public' && req.method() === 'GET') return json({ shopName: 'Threadrop', chatEnabled: false, statusLabels: {} })
    if (path === '/api/filters' && req.method() === 'GET') return json({ aesthetics: catalog.aesthetics.map(aesthetic => aesthetic.name) })
    if (path === '/api/collections' && req.method() === 'GET') return json(catalog.collections.map(({ slug, name }) => ({ slug, name })))
    if (req.method() !== 'GET') report.mutations.push(`${req.method()} ${path}`)
    report.unexpectedRequests.push(`${req.method()} ${path}`)
    return route.fulfill({ status: 500, json: { title: 'Unexpected fixture request' } })
  })
  await page.goto(`${origin}/bag`)
  const main = page.locator('main.store-bag')
  await main.locator(initial === 'error' ? '[role="alert"]' : '.store-bag-line').waitFor()
  return { page, context, main, state: value => { state = value; held?.(); held = null }, gets: () => gets, pending: () => held !== null }
}
async function capture(page, name) {
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(350)
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, 'no horizontal overflow')
  if (output) await page.screenshot({ path: `${output}/${name}.png`, fullPage: true })
}
async function noEmpty(main) {
  assert.equal(await main.getByText('Your bag is empty.', { exact: true }).count(), 0)
  assert.equal(await main.getByRole('link', { name: 'Explore the collections', exact: true }).count(), 0)
}
async function preserved(page) {
  assert.equal(await page.evaluate(() => localStorage.getItem('tr_cart')), legacy)
  assert.equal(await page.evaluate(() => localStorage.getItem('tr_server_cart:guest')), 'fixture-only-session')
}

for (const width of [2560, 1280, 390]) {
  test(`initial fetch failure is not an empty bag (${width})`, async () => {
    const { page, context, main } = await setup(width)
    try {
      await noEmpty(main)
      assert.equal(await main.getByRole('button', { name: 'Retry', exact: true }).count(), 1)
      assert.equal(await main.getByRole('button', { name: 'Restore previous bag' }).count(), 1)
      await preserved(page)
      await capture(page, `error-${width}`)
      report.cases.push(`initial-error-${width}`)
    } finally { await context.close() }
  })
  for (const result of ['empty', 'populated']) {
    test(`Retry recovers to ${result} (${width})`, async () => {
      const { page, context, main, state, gets } = await setup(width)
      try {
        state(result)
        await main.getByRole('button', { name: 'Retry', exact: true }).click()
        await main.locator(result === 'empty' ? '.store-bag-empty' : '.store-bag-line').waitFor()
        assert.ok(gets() >= 2)
        assert.equal(await main.locator('[role="alert"]').count(), 0)
        if (result === 'empty') assert.equal(await main.getByText('Your bag is empty.', { exact: true }).count(), 1)
        else { await noEmpty(main); assert.equal(await main.getByRole('heading', { name: 'Order summary' }).count(), 1) }
        if (result === 'empty') assert.doesNotMatch(await main.locator('.store-bag-empty').innerText(), /\bcute\b/i)
        await preserved(page)
        await capture(page, `retry-${result}-${width}`)
        report.cases.push(`retry-${result}-${width}`)
      } finally { await context.close() }
    })
  }
  test(`pending or failed Retry never claims the bag is empty (${width})`, async () => {
    const { page, context, main, state, gets } = await setup(width)
    try {
      state('held')
      const previousGets = gets()
      await main.getByRole('button', { name: 'Retry', exact: true }).click()
      await page.waitForFunction(() => !document.querySelector('main [role="alert"]'))
      assert.ok(gets() > previousGets)
      await noEmpty(main)
      await capture(page, `retry-pending-${width}`)
      state('error')
      await main.locator('[role="alert"]').waitFor()
      await noEmpty(main)
      await preserved(page)
      await capture(page, `retry-failed-${width}`)
      report.cases.push(`retry-pending-failed-${width}`)
    } finally { state('error'); await context.close() }
  })
  for (const entry of ['focus', 'retry-remount']) {
    for (const result of ['empty', 'populated', 'error']) {
      test(`${entry} pending recovery to ${result} never invents an empty bag (${width})`, async () => {
        const { page, context, main, state, pending, gets } = await setup(width)
        try {
          state('held')
          const previousGets = gets()
          if (entry === 'focus') await page.evaluate(() => window.dispatchEvent(new Event('focus')))
          else await main.getByRole('button', { name: 'Retry', exact: true }).click()
          for (let i = 0; i < 100 && !pending(); i++) await page.waitForTimeout(20)
          assert.ok(pending(), 'refresh GET is held pending')
          assert.ok(gets() > previousGets)
          if (entry === 'retry-remount') {
            // Client navigation keeps CartProvider mounted but destroys the Bag instance.
            await page.evaluate(() => { history.pushState(null, '', '/track'); window.dispatchEvent(new PopStateEvent('popstate')) })
            await main.waitFor({ state: 'detached' })
            await page.goBack()
            await main.waitFor()
          }
          await capture(page, `${entry}-pending-${result}-${width}`)
          await noEmpty(main)
          assert.ok(pending(), 'no response was released during pending assertions')
          await preserved(page)
          state(result)
          await main.locator(result === 'error' ? '[role="alert"]' : result === 'empty' ? '.store-bag-empty' : '.store-bag-line').waitFor()
          if (result === 'empty') assert.equal(await main.getByText('Your bag is empty.', { exact: true }).count(), 1)
          else await noEmpty(main)
          if (result !== 'error') assert.equal(await main.locator('[role="alert"]').count(), 0)
          if (result === 'populated') assert.equal(await main.getByRole('heading', { name: 'Order summary' }).count(), 1)
          await preserved(page)
          await capture(page, `${entry}-resolved-${result}-${width}`)
          report.cases.push(`${entry}-pending-${result}-${width}`)
        } finally { state('error'); await context.close() }
      })
    }
  }
  test(`failed refresh retains loaded lines (${width})`, async () => {
    const { page, context, main, state } = await setup(width, 'populated')
    try {
      state('error')
      await page.evaluate(() => window.dispatchEvent(new Event('focus')))
      await main.locator('[role="alert"]').waitFor()
      await noEmpty(main)
      assert.equal(await main.locator('.store-bag-line').count(), 1)
      await main.getByRole('button', { name: 'Retry', exact: true }).click()
      await main.locator('[role="alert"]').waitFor()
      assert.equal(await main.locator('.store-bag-line').count(), 1)
      await preserved(page)
      await capture(page, `cached-error-${width}`)
      report.cases.push(`cached-error-${width}`)
    } finally { await context.close() }
  })
}

test('fixture safety: no unhandled API, page errors or commerce mutations', () => {
  assert.deepEqual(report.unexpectedRequests, [])
  assert.deepEqual(report.pageErrors, [])
  assert.deepEqual(report.mutations, [])
})
