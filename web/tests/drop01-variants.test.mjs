import test from 'node:test';
import assert from 'node:assert/strict';
import { isDrop01Combination } from '../src/lib/drop01Variants.ts';
test('Drop01 keeps Adult XS–3XL and Youth S–L only for both colors after option changes', () => {
 const sizes=['XS','S','M','L','XL','2XL','3XL'];
 const combos=['White','Black'].flatMap(color=>['Adult','Youth'].flatMap(style=>sizes.map(size=>({'Màu':color,Style:style,Size:size}))));
 const valid=combos.filter(c=>isDrop01Combination(c));
 assert.equal(valid.length,20);
 assert.equal(valid.filter(c=>c.Style==='Youth').length,6);
 assert.equal(isDrop01Combination({'Màu':'Black',Style:'Youth',Size:'XS'}),false);
 assert.equal(isDrop01Combination({'Màu':'White',Style:'Adult',Size:'3XL'}),true);
});
