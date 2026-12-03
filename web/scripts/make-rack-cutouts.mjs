// Tạo ảnh áo tách nền (WebP trong suốt, cạnh dài ≤ 1024px) cho giá treo 3D từ data/rack-raw.
// Nguồn: 10 ảnh "áo treo" 1600×2000, nền phẳng #E2E2E0, khung áo ghi trong manifest.json.
// Bỏ móc vẽ sẵn (y < 270) và bóng dưới gấu (y > 1870) vì cảnh 3D tự dựng móc + bóng.
// Chạy: node scripts/make-rack-cutouts.mjs [--variants-only] (cần Playwright Chromium)
import { chromium } from 'playwright'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const web = join(dirname(fileURLToPath(import.meta.url)), '..')
const rawDir = join(web, '../data/rack-raw')
const productsDir = join(web, 'public/products')
const catalogPath = join(productsDir, 'catalog.json')
const catalog = JSON.parse(await readFile(catalogPath, 'utf8'))
const manifest = JSON.parse(await readFile(join(rawDir, 'manifest.json'), 'utf8'))
const MAX = 1024
const BG = [0xe2, 0xe2, 0xe0]

const slugColor = (c) => c.toLowerCase().replace(/\s+/g, '-')
const palette = {
  black: { id: 'black', name: 'Đen', hex: '#161616' },
  charcoal: { id: 'charcoal', name: 'Xám than', hex: '#3b3b3d' },
  natural: { id: 'natural', name: 'Mộc', hex: '#ebe6d9' },
  white: { id: 'white', name: 'Trắng', hex: '#f5f5f3' },
}
const palettesBySource = { black: 'charcoal', charcoal: 'black', natural: 'white', white: 'natural', 'light-pink': 'natural', 'light-blue': 'white' }
const variantsOnly = process.argv.includes('--variants-only')
const browser = await chromium.launch()
const page = await browser.newPage()

try {
 for (const m of manifest) {
  const png = await readFile(join(rawDir, m.file))
  const [gx0, gy0, gx1, gy1] = m.garment_bounds
  const sourceColor = slugColor(m.color)
  const variant = palette[palettesBySource[sourceColor]]
  const product = catalog.products.find((item) => item.slug === m.design)
  const original = product?.colors.find(({ id }) => id === sourceColor)
  if (!original || !variant) throw new Error(`Không tìm thấy màu cho ${m.design}`)
  const inkBox = m.source_ink_box.map((n, i) => {
    const axis = i % 2
    return m.garment_bounds[axis] + (n - m.source_garment_bounds[axis]) * m.uniform_scale
  })
  const target = variant.hex.slice(1).match(/../g).map((part) => Number.parseInt(part, 16))
  const res = await page.evaluate(async ({ b64, box, inkBox, target, dark, variantsOnly, BG, MAX }) => {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = `data:image/png;base64,${b64}` })
    const pad = 4
    const x0 = Math.max(0, box[0] - pad), y0 = box[1], x1 = Math.min(img.naturalWidth - 1, box[2] + pad), y1 = box[3]
    const W = x1 - x0 + 1, H = y1 - y0 + 1
    const c = new OffscreenCanvas(W, H); const x = c.getContext('2d', { willReadFrequently: true })
    x.drawImage(img, -x0, -y0)
    const d = x.getImageData(0, 0, W, H)
    const dist = (i) => Math.hypot(d.data[i] - BG[0], d.data[i + 1] - BG[1], d.data[i + 2] - BG[2])
    // flood nền từ viền ảnh crop (nền phẳng tuyệt đối → ngưỡng rất thấp)
    const bg = new Uint8Array(W * H)
    const st = []
    const push = (px, py) => { const p = py * W + px; if (!bg[p] && dist(p * 4) < 3.5) { bg[p] = 1; st.push(p) } }
    for (let i = 0; i < W; i++) { push(i, 0); push(i, H - 1) }
    for (let j = 0; j < H; j++) { push(0, j); push(W - 1, j) }
    while (st.length) { const p = st.pop(); const px = p % W, py = (p / W) | 0; if (px) push(px - 1, py); if (px < W - 1) push(px + 1, py); if (py) push(px, py - 1); if (py < H - 1) push(px, py + 1) }
    // bỏ đoạn chân móc vẽ sẵn còn sót ở đỉnh: các hàng trên cùng chỉ có một vệt mảnh (< 16px)
    for (let py = 0; py < H; py++) {
      let n = 0
      for (let px = 0; px < W; px++) if (!bg[py * W + px]) n++
      if (n >= 16) break
      for (let px = 0; px < W; px++) bg[py * W + px] = 1
    }
    // chân móc vẽ đè lên cổ sau (áo sáng): vạch tối mảnh ở cột giữa → lấy màu vải hai bên
    const lum = (i) => 0.299 * d.data[i] + 0.587 * d.data[i + 1] + 0.114 * d.data[i + 2]
    const cx = Math.round(W / 2)
    for (let py = 0; py < Math.min(H, 90); py++) for (let px = cx - 7; px <= cx + 7; px++) {
      const p = py * W + px, l = px - 9, r = px + 9
      if (bg[p] || lum(p * 4) > 110) continue
      const lb = bg[py * W + l], rb = bg[py * W + r]
      if (lb && rb) { bg[p] = 1; continue }
      const ll = lb ? 255 : lum((py * W + l) * 4), rl = rb ? 255 : lum((py * W + r) * 4)
      if (Math.min(ll, rl) - lum(p * 4) < 45) continue
      const src = lb ? py * W + r : rb ? py * W + l : -1
      for (let k = 0; k < 3; k++) d.data[p * 4 + k] = src >= 0 ? d.data[src * 4 + k] : (d.data[(py * W + l) * 4 + k] + d.data[(py * W + r) * 4 + k]) / 2
    }
    // alpha viền: so khoảng cách màu tới nền với màu áo ngay bên trong (khử viền nền)
    const out = x.createImageData(W, H)
    for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) {
      const p = py * W + px, o = p * 4
      let a = bg[p] ? 0 : 1
      if (!bg[p]) {
        // pixel áo sát nền: tìm màu áo "đặc" cách 2px để ước lượng độ phủ
        let edge = false
        for (let k = 0; k < 4 && !edge; k++) { const nx = px + [1, -1, 0, 0][k], ny = py + [0, 0, 1, -1][k]; if (nx >= 0 && ny >= 0 && nx < W && ny < H && bg[ny * W + nx]) edge = true }
        if (edge) {
          let best = 0
          for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
            const nx = px + dx, ny = py + dy
            if (nx < 0 || ny < 0 || nx >= W || ny >= H || bg[ny * W + nx]) continue
            const dd = dist((ny * W + nx) * 4)
            if (dd > best) best = dd
          }
          if (best > 6) a = Math.min(1, Math.max(0.15, dist(o) / best))
        }
      }
      for (let k = 0; k < 3; k++) out.data[o + k] = a > 0 ? Math.max(0, Math.min(255, (d.data[o + k] - BG[k] * (1 - a)) / a)) : 0
      out.data[o + 3] = Math.round(a * 255)
    }
    const s = Math.min(1, MAX / Math.max(W, H))
    const oc = new OffscreenCanvas(Math.round(W * s), Math.round(H * s)); const ox = oc.getContext('2d')
    ox.imageSmoothingQuality = 'high'
    async function encode() {
      x.putImageData(out, 0, 0)
      ox.clearRect(0, 0, oc.width, oc.height)
      ox.drawImage(c, 0, 0, oc.width, oc.height)
      const blob = await oc.convertToBlob({ type: 'image/webp', quality: 0.9 })
      const buf = new Uint8Array(await blob.arrayBuffer())
      let bin = ''
      for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000))
      return btoa(bin)
    }
    const original = variantsOnly ? null : await encode()

    // Lấy màu vải ở gấu giữa, tránh bo áo và biên bán trong suốt.
    const hem = []
    for (let y = Math.floor(H * 0.88); y < H * 0.94; y += 4) {
      for (let px = Math.floor(W * 0.35); px < W * 0.65; px += 4) {
        const i = (y * W + px) * 4
        if (out.data[i + 3] === 255) hem.push(lum(i))
      }
    }
    if (!hem.length) throw new Error('Không lấy được màu vải ở gấu áo')
    hem.sort((a, b) => a - b)
    const low = hem[Math.floor(hem.length * 0.10)]
    const high = hem[Math.floor(hem.length * 0.90)]
    const mid = hem[Math.floor(hem.length / 2)]
    const hemColor = [0, 0, 0]
    let samples = 0
    for (let y = Math.floor(H * 0.88); y < H * 0.94; y += 4) {
      for (let px = Math.floor(W * 0.35); px < W * 0.65; px += 4) {
        const i = (y * W + px) * 4
        if (out.data[i + 3] !== 255 || lum(i) < low || lum(i) > high) continue
        for (let ch = 0; ch < 3; ch++) hemColor[ch] += out.data[i + ch]
        samples++
      }
    }
    const base = hemColor.map((sum) => sum / samples)
    const clamp = (v) => Math.min(1, Math.max(0, v))
    const [inkL, inkT, inkR, inkB] = inkBox
    for (let y = 0; y < H; y++) for (let px = 0; px < W; px++) {
      const i = (y * W + px) * 4
      if (!out.data[i + 3]) continue
      let fabric = 1
      if (px + x0 >= inkL - 14 && px + x0 <= inkR + 14 && y + y0 >= inkT - 14 && y + y0 <= inkB + 14) {
        // Trong khung hình in, sai khác sắc độ hoặc tương phản lớn là mực in.
        const r = out.data[i], g = out.data[i + 1], b = out.data[i + 2]
        const hue = Math.max(Math.abs(r - g - (base[0] - base[1])), Math.abs(b - g - (base[2] - base[1])))
        const light = 0.299 * r + 0.587 * g + 0.114 * b
        const contrast = Math.max(0, low - light, light - high)
        fabric = 1 - Math.max(clamp((hue - 4) / 8), clamp((contrast - (dark ? 8 : 14)) / 13))
      }
      for (let ch = 0; ch < 3; ch++) {
        const value = out.data[i + ch]
        const mapped = dark ? value + target[ch] - base[ch] : value * target[ch] / Math.max(base[ch], mid * 0.7, 1)
        out.data[i + ch] = value + (mapped - value) * fabric
      }
    }
    return { original, variant: await encode(), w: oc.width, h: oc.height }
  }, { b64: png.toString('base64'), box: [gx0, gy0, gx1, gy1], inkBox, target, dark: sourceColor === 'black' || sourceColor === 'charcoal', variantsOnly, BG, MAX })
  const dir = join(productsDir, m.design)
  await mkdir(dir, { recursive: true })
  if (res.original) await writeFile(join(dir, `${sourceColor}-${m.side}.webp`), Buffer.from(res.original, 'base64'))
  const filename = `${variant.id}-${m.side}.webp`
  await writeFile(join(dir, filename), Buffer.from(res.variant, 'base64'))

  Object.assign(original, { w: res.w, h: res.h })
  const generated = { ...variant, front: `/products/${m.design}/${filename}`, back: null, w: res.w, h: res.h }
  const existing = product.colors.find(({ id }) => id === variant.id)
  if (existing) Object.assign(existing, generated, { back: existing.back })
  else product.colors.push(generated)
  console.log(m.design.padEnd(26), sourceColor.padEnd(10), '→', variant.id.padEnd(10), `${res.w}x${res.h}`)
 }
 const next = `${catalogPath}.tmp`
 await writeFile(next, `${JSON.stringify(catalog, null, 2)}\n`)
 await rename(next, catalogPath)
} finally {
 await browser.close()
}
