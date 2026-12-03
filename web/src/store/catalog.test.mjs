import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { filterProducts } from './catalog.ts'

const products = [
  { slug: 'night', name: 'Night Bloom Tee', aesthetic: 'dark', collection: 'after-hours', type: 'Tee', sizes: ['S', 'M'], priceFrom: 32, isNew: true },
  { slug: 'cloud', name: 'Cloud Hoodie', aesthetic: 'y2k', collection: 'daydream', type: 'Hoodie', sizes: ['M', 'L'], priceFrom: 58, isNew: false },
]
test('combines aesthetic, collection, garment, size and price filters', () => {
  assert.deepEqual(filterProducts(products, { aesthetic: 'dark', collection: 'after-hours', type: 'Tee', size: 'M', min: '30', max: '35' }).map(p => p.slug), ['night'])
})
test('canonical aesthetic names from API navigation match normalized storefront slugs', () => {
  assert.deepEqual(filterProducts(products, { aesthetic: 'Dark' }).map(p => p.slug), ['night'])
  assert.deepEqual(filterProducts([{ ...products[0], collection: 'first', collectionSlugs: ['first', 'second'] }], { collection: 'second' }).map(p => p.slug), ['night'])
})
test('ignores malformed price bounds from a shared URL', () => {
  assert.deepEqual(filterProducts(products, { max: 'oops' }).map(p => p.slug), ['night', 'cloud'])
})
test('sorts without mutating the source catalog', () => {
  assert.deepEqual(filterProducts(products, { sort: 'price_desc' }).map(p => p.slug), ['cloud', 'night'])
  assert.equal(products[0].slug, 'night')
})
test('supports search, new drops, and a genuine empty result', () => {
  assert.deepEqual(filterProducts(products, { q: ' NIGHT ', isNew: 'true' }).map(p => p.slug), ['night'])
  assert.deepEqual(filterProducts(products, { aesthetic: 'dark', type: 'Hoodie' }), [])
})
test('sample catalog is replaceable, referentially valid, and cannot create fake orders', async () => {
  const data = JSON.parse(await readFile(new URL('./catalog.sample.json', import.meta.url), 'utf8'))
  assert.deepEqual(data.aesthetics.map(a => [a.slug, a.name]), [
    ['dark', 'Dark'], ['cute', 'Cute'], ['grunge', 'Grunge'], ['y2k', 'Y2K'], ['anime-inspired', 'Anime-inspired'],
  ])
  const aesthetics = new Set(data.aesthetics.map(a => a.slug))
  for (const c of data.collections) assert.ok(aesthetics.has(c.aesthetic))
  for (const p of data.products) assert.ok(aesthetics.has(p.aesthetic))
  assert.ok(data.collections.some(c => c.slug === data.latestCollection))
  assert.equal(new Set(data.products.map(p => p.slug)).size, data.products.length)
  for (const p of data.products) {
    assert.ok(data.collections.some(c => c.slug === p.collection && c.aesthetic === p.aesthetic))
    assert.ok(p.priceFrom > 0 && p.colors.length)
    assert.ok(p.sizes.length || p.isPreview)
    assert.equal(p.commerceSlug, null)
    const assetUrl = file => file.startsWith('/') ? new URL(`../../public${file}`, import.meta.url) : new URL(`./assets/${file}`, import.meta.url)
    await readFile(assetUrl(p.image))
    for (const file of Object.values(p.imagesByColor ?? {})) await readFile(assetUrl(file))
  }
})
test('demo seed uses the storefront aesthetic names and no retired label', async () => {
  const data = JSON.parse(await readFile(new URL('./catalog.sample.json', import.meta.url), 'utf8'))
  const seed = await readFile(new URL('../../../api/Data/Seed.cs', import.meta.url), 'utf8')
  const products = [...seed.matchAll(/await P\("([^"]+)"[\s\S]*?,\s*"([^"]+)", (?:true|false), [\d.]+, \d+, \d+\);/g)]
  assert.equal(products.length, 11)
  for (const [, name, aesthetic] of products) {
    assert.ok(data.aesthetics.some(a => a.name === aesthetic), `${name}: ${aesthetic}`)
  }
  assert.doesNotMatch(seed, /\bcute\b/i)
})
