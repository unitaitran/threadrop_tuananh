import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

export const previewSizes = [
  {style:'Adult',sizes:['XS','S','M','L','XL','2XL','3XL']},
  {style:'Youth',sizes:['S','M','L']},
];
export async function loadConfiguredPreviewCatalog(origin) {
  const response=await fetch(`${origin}/api/catalog`);
  assert.equal(response.status,200,'read actual catalog; bundled fallback cannot prove prepared variants');
  const catalog=await response.json();
  const source=JSON.parse(await readFile(new URL('../public/drop01/catalog.json',import.meta.url),'utf8'));
  assert.deepEqual(catalog.products.map(p=>p.slug).sort(),source.products.map(p=>p.slug).sort());
  for(const p of catalog.products) {
    assert.equal(p.isPreview,true);
    assert.equal(p.commerceSlug,null);
    assert.equal(p.orderable,false);
    assert.deepEqual(p.colors.map(c=>c.name).sort(),['Black','White']);
    assert.deepEqual(p.sizeOptions,previewSizes);
    for(const color of ['White','Black']) assert.ok(p.imagesByColor[color],`${p.slug}: ${color} image is configured`);
    assert.notEqual(p.imagesByColor.White,p.imagesByColor.Black);
  }
  return catalog;
}
export async function assertConfiguredPreviewOptions(page,product) {
  const sizes=page.locator('.store-product-option').filter({hasText:'Size:'}).locator('.store-product-sizes button');
  for(const group of previewSizes) {
    await page.getByRole('button',{name:group.style,exact:true}).click();
    assert.deepEqual(await sizes.allTextContents(),group.sizes);
  }
  await page.getByRole('button',{name:'Adult',exact:true}).click();
  assert.equal(await page.getByRole('button',{name:'Add to bag',exact:true}).isDisabled(),true);
  for(const color of ['White','Black']) {
    await page.getByRole('button',{name:color,exact:true}).click();
    assert.equal(await page.locator('.store-product-stage img').getAttribute('src'),product.imagesByColor[color]);
    assert.equal(await page.getByRole('button',{name:color,exact:true}).getAttribute('aria-pressed'),'true');
  }
  await page.getByRole('button',{name:product.colors[0].name,exact:true}).click();
}
