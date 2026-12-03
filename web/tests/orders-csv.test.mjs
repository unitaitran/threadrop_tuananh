import { test } from 'node:test';
import assert from 'node:assert/strict';
import { exportSelectedOrders } from '../src/ops/orders-csv.ts';

test('selected CSV preserves API financial columns and quoted multiline fields with exact code match', async () => {
  const result = await exportSelectedOrders(['TR-1'], async () => 'code,customer,subtotal,tax,total\r\nTR-10,Other,10,1,11\r\n"TR-1","A, B\nC ""D""",20,2,22\r\n');
  assert.equal(result.csv, '\uFEFFcode,customer,subtotal,tax,total\r\n"TR-1","A, B\nC ""D""",20,2,22\r\n');
  assert.deepEqual(result.failed, []);
  assert.equal(result.exported, 1);
});

test('selected CSV continues after per-order failures, dedupes and reports progress', async () => {
  const progress = [];
  const result = await exportSelectedOrders(['A', 'B', 'A', 'C'], async code => {
    if (code === 'B') throw new Error('Forbidden');
    return `code,total\n${code},12\n`;
  }, (done, total) => progress.push([done, total]));
  assert.equal(result.exported, 2);
  assert.equal(result.failed[0].code, 'B');
  assert.match(result.failed[0].error.message, /Forbidden/);
  assert.deepEqual(progress, [[1, 3], [2, 3], [3, 3]]);
  assert.equal(result.csv, '\uFEFFcode,total\r\nA,12\r\nC,12\r\n');
});
