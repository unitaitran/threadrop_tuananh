// Chụp và kiểm chứng bộ sưu tập trên home (dev server).
// node scripts/rack-capture.mjs [baseUrl] [outDir]
import assert from 'node:assert/strict'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright'

const base = process.argv[2] ?? 'http://localhost:5180'
const out = process.argv[3] ?? 'test-results/rack-capture'
const catalog = JSON.parse(await readFile(new URL('../src/store/catalog.sample.json', import.meta.url), 'utf8'))
await mkdir(out, { recursive: true })
const browser = await chromium.launch({ args: ['--use-angle=d3d11', '--enable-gpu-rasterization', '--ignore-gpu-blocklist'] })
const report = []
const log = (line) => { report.push(line); console.log(line) }
const shot = (page, name) => page.screenshot({ path: join(out, `${name}.png`) })
const dialog = (page) => page.locator('.rk-shop-overlay:not([inert])').getByRole('dialog')
const bag = (page, count) => page.getByRole('button', { name: `Giỏ bộ sưu tập, ${count} sản phẩm` })
const choice = (page, name) => dialog(page).getByRole('radio', { name, exact: true }).locator('..')

async function stubStore(page) {
  await page.route('https://fonts.googleapis.com/**', (route) => route.abort())
  await page.route('**/api/**', (route) => {
    const responses = {
      '/api/catalog': catalog,
      '/api/settings/public': { shopName: 'Threadrop', chatEnabled: false },
      '/api/home': { banners: [], collections: [] },
      '/api/collections': catalog.collections,
      '/api/filters': { aesthetics: catalog.aesthetics.map(({ name }) => name) },
      '/api/cart': { version: 1, lines: [] },
    }
    return route.fulfill({ json: responses[new URL(route.request().url()).pathname] ?? [] })
  })
}

async function drag(cdp, from, to) {
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [from] })
  for (let i = 1; i <= 8; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{
      x: from.x + (to.x - from.x) * i / 8, y: from.y + (to.y - from.y) * i / 8,
    }] })
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
}

const goto = (page, path) => page.goto(base + path, { waitUntil: 'domcontentloaded' })

async function opensPiece(page) {
  await dialog(page).waitFor()
  const url = new URL(page.url())
  assert.equal(url.pathname, '/')
  assert(url.searchParams.has('piece'))
}

async function closePiece(page) {
  await page.keyboard.press('Escape')
  await page.waitForURL((url) => !url.searchParams.has('piece'))
  await dialog(page).waitFor({ state: 'hidden' })
}

async function exercise(page, context, width, height) {
  const narrow = width === 390
  await stubStore(page)
  await goto(page, '/?rack=3d')
  const stage = page.locator('.tr-home-rack-stage')
  await stage.locator('.rk-preview[data-view="3d"][data-rendering="true"]').waitFor({ timeout: 25000 })
  await stage.locator('.rk-preview-canvas').evaluate((el) => el.getAnimations()[0]?.finished)
  assert.equal(await page.getByRole('main').count(), 1)
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width)
  assert.equal(await page.getByRole('link', { name: 'Browse this drop' }).getAttribute('href'), '/#drop-shop')
  await shot(page, `${width}-home-rack`)
  const canvas = await stage.boundingBox()
  const cdp = narrow ? await context.newCDPSession(page) : null
  if (cdp) {
    const y = Math.round(canvas.y + canvas.height * .59)
    const before = await page.evaluate(() => window.__rack.openProduct())
    await drag(cdp, { x: 305, y }, { x: 95, y })
    await page.waitForFunction((index) => window.__rack.openProduct() !== index, before)
    await page.waitForTimeout(360)
    const point = await page.evaluate(() => window.__rack.screenOf(window.__rack.openProduct()))
    await page.touchscreen.tap(canvas.x + point.x, canvas.y + point.y)
  } else {
    const point = await page.evaluate(() => window.__rack.screenOf(3))
    await page.mouse.move(canvas.x + point.x, canvas.y + point.y)
    await stage.locator('.rk-label.is-on').getByText('Moonnap Balloon Hoodie').waitFor()
    await stage.locator('.rk-preview-canvas').focus()
    await page.keyboard.press('Enter')
  }
  await opensPiece(page)
  assert(await page.evaluate(() => window.history.state?.usr?.rackOrigin?.w > 0))
  await stage.locator('[data-rendering="false"]').waitFor({ state: 'attached' })
  await closePiece(page)
  await stage.locator('[data-rendering="true"]').waitFor()
  if (cdp) {
    const y = Math.round(canvas.y + canvas.height * .64)
    await drag(cdp, { x: 190, y }, { x: 190, y: y - 140 })
    await page.waitForFunction(() => scrollY > 35)
  }

  await page.getByRole('link', { name: 'Lookbook', exact: true }).click()
  await page.waitForURL('**/#drop-looks')
  await page.waitForFunction(() => {
    const top = document.getElementById('drop-looks').getBoundingClientRect().top
    const settled = Math.abs(top - (window.__lookTop ?? top + 99)) < 0.5
    window.__lookTop = top
    return settled && top >= 0 && top <= 135
  })
  const cookbook = page.locator('#drop-looks')
  const next = cookbook.getByRole('button', { name: 'Bộ sau' })
  assert.equal(await cookbook.locator('.rk-look-index button').count(), 5)
  await next.click()
  await page.waitForURL('**outfit=moonnap#drop-looks')
  await cookbook.locator('article:not([inert])').getByRole('heading', { name: 'Một chiều trên mây' }).waitFor()
  await cookbook.locator('article[inert]').waitFor({ state: 'detached' })
  await stage.locator('[data-rendering="false"]').waitFor()
  await shot(page, `${width}-home-lookbook`)
  await next.press('End')
  await page.waitForURL('**outfit=wind-map#drop-looks')
  await cookbook.locator('article:not([inert])').getByRole('link', { name: 'Xem bộ này' }).click()
  await page.waitForURL('**look=wind-map#drop-shop')
  const grid = page.locator('#drop-shop')
  const cards = grid.locator('.rk-card')
  await grid.getByText('2 sản phẩm', { exact: true }).waitFor()
  assert.equal(await cards.count(), 2)
  await grid.getByRole('button', { name: 'Xóa lọc' }).click()
  await grid.getByText('10 sản phẩm', { exact: true }).waitFor()
  await grid.getByRole('button', { name: 'Giá', exact: true }).click()
  await page.getByRole('listbox', { name: 'Giá' }).getByRole('option', { name: 'Dưới 400.000 ₫', exact: true }).click()
  await grid.getByText('5 sản phẩm', { exact: true }).waitFor()
  assert.equal(new URL(page.url()).hash, '#drop-shop')
  await grid.getByRole('button', { name: 'Xóa lọc' }).click()
  await grid.getByText('10 sản phẩm', { exact: true }).waitFor()
  await cards.first().locator('img.is-ready').waitFor()
  assert.equal(await grid.locator('.rk-shop-grid').evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length), narrow ? 2 : 4)
  await shot(page, `${width}-home-shop`)

  await cards.first().click()
  await opensPiece(page)
  const top = await page.evaluate(() => scrollY)
  const add = dialog(page).getByRole('button', { name: 'Thêm vào giỏ' })
  await add.click()
  await dialog(page).getByText('Chọn size trước nhé').waitFor()
  await choice(page, 'Xám than').click()
  await choice(page, 'M').click()
  await dialog(page).getByAltText('Rootbound Lantern Tee, màu xám than').waitFor()
  await page.waitForTimeout(600)
  await shot(page, `${width}-home-detail`)
  await add.click()
  await page.locator('.rk-flight').waitFor()
  await bag(page, 1).click()
  const cart = page.getByRole('dialog', { name: /^Giỏ bộ sưu tập/ })
  await cart.getByText('Xám than · M', { exact: false }).waitFor()
  assert(await cart.getByRole('button', { name: 'Thanh toán' }).isDisabled())
  await page.waitForTimeout(290)
  await shot(page, `${width}-home-cart`)
  await page.keyboard.press('Escape')
  assert(new URL(page.url()).searchParams.has('piece'))
  await closePiece(page)
  assert(Math.abs(await page.evaluate(() => scrollY) - top) < 4)
  await page.waitForFunction(() => document.activeElement?.getAttribute('data-rk-card') === 'rootbound-lantern')

  await page.getByRole('button', { name: 'Stylist', exact: true }).click()
  const input = page.getByRole('textbox', { name: 'Tin nhắn cho stylist' })
  await input.fill('1m70, 60kg, đi chơi')
  await input.press('Enter')
  await page.getByRole('heading', { name: 'Quỹ đạo mùa hè', exact: true }).waitFor()
  await page.getByRole('button', { name: 'Thêm cả bộ vào giỏ' }).click()
  await page.getByText('Đã thêm cả bộ vào giỏ.').waitFor()
  await bag(page, 3).waitFor()
  await shot(page, `${width}-home-stylist`)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await bag(page, 3).waitFor()
  assert(!(await page.evaluate(() => document.body.style.overflow)))
  log(`[${width}×${height}] giá treo ${narrow ? 'vuốt ngang + cuộn dọc' : 'hover + bàn phím'}, 5 bộ phối, lọc 10 → 2, chi tiết giữ vị trí, giỏ 1 + 2 sau tải lại`)
}

try {
  for (const [width, height] of [[2560, 1440], [1440, 900], [390, 844]]) {
    const mobile = width === 390
    const viewport = { width, height }
    const record = width === 1440
    const context = await browser.newContext({ viewport, isMobile: mobile, hasTouch: mobile,
      deviceScaleFactor: mobile ? 2 : 1, ...(record ? { recordVideo: { dir: out, size: viewport } } : {}) })
    const page = await context.newPage()
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    try {
      await exercise(page, context, width, height)
      assert.deepEqual(errors, [])
    } finally {
      await context.close()
      if (record) await rename(await page.video().path(), join(out, '1440-home.webm'))
    }
  }
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' })
  await stubStore(page)
  await goto(page, '/rack?rack=3d')
  await page.waitForURL('**/?rack=3d#drop-rack')
  const poster = page.locator('.rk-preview-poster')
  await poster.locator('img.is-ready:visible').first().waitFor()
  assert.equal(await page.locator('canvas').count(), 0)
  assert.equal(await poster.locator('a:visible').count(), 3)
  await shot(page, '390-home-reduced')
  await poster.locator('a:visible').first().click()
  await opensPiece(page)
  await closePiece(page)
  await goto(page, '/rack/rootbound-lantern')
  await page.waitForURL('**/?piece=rootbound-lantern#drop-rack')
  await opensPiece(page)
  await closePiece(page)
  await goto(page, '/rack/shop/rootbound-lantern?color=charcoal')
  await page.waitForURL('**color=charcoal&piece=rootbound-lantern#drop-shop')
  await opensPiece(page)
  await choice(page, 'M').click()
  await dialog(page).getByRole('button', { name: 'Thêm vào giỏ' }).click()
  assert.equal(await page.locator('.rk-flight').count(), 0)
  await bag(page, 1).waitFor()
  await closePiece(page)
  await goto(page, '/rack/shop?look=moonnap')
  await page.waitForURL('**/?look=moonnap#drop-shop')
  await page.locator('#drop-shop').getByText('2 sản phẩm', { exact: true }).waitFor()
  await goto(page, '/rack/lookbook#mo-ban')
  await page.waitForURL('**/?outfit=wind-map#drop-looks')
  await page.locator('#drop-looks').getByRole('heading', { name: 'Theo dấu gió' }).waitFor()
  assert.equal(await page.getByRole('timer').count(), 0)
  await goto(page, '/shop')
  await page.locator('.store-shop').waitFor()
  assert.equal(await page.locator('#drop-rack').count(), 0)
  await page.close()
  log('Đường dẫn /rack cũ chuyển về đúng phần của home. Giảm chuyển động dùng ảnh. /shop vẫn mở riêng.')
} finally {
  await browser.close()
  await writeFile(join(out, 'report-home.txt'), `${report.join('\n')}\n`)
}
