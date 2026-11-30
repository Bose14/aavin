import test from 'node:test';
import assert from 'node:assert/strict';

test('template rows expand to one row per shift; blank shifts and BMCs are ignored', async () => {
  const { expandBulkRows } = await import('../dist/lib/milkBulk.js');
  const rows = expandBulkRows([
    { 'BMC Code': 'B1', 'BMC Name': 'One', Date: '28/11/2026', 'AM Qty (L)': 100, 'AM Fat %': 4.2, 'AM SNF %': 8.1, 'PM Qty (L)': 80, 'PM Fat %': 4.4, 'PM SNF %': 8.2, 'PM Rejection (L)': 5, 'Rejection Reason': 'Sour' },
    { 'BMC Code': 'B2', Date: '28/11/2026', 'AM Qty (L)': '', 'PM Qty (L)': '' },
    { 'BMC Code': 'B3', Date: '28/11/2026', 'AM Qty (L)': 50, 'AM Fat %': 4, 'AM SNF %': 8, 'PM Qty (L)': '' },
  ]);
  assert.equal(rows.length, 3);
  assert.deepEqual(rows.map((r) => [r['BMC Code'], r.Shift, r.__row]), [['B1', 'AM', 2], ['B1', 'PM', 2], ['B3', 'AM', 4]]);
  assert.equal(rows[1]['Rejection (L)'], 5);
  assert.equal(rows[1]['Fat %'], 4.4);
});

test('the older one-line-per-shift layout still works', async () => {
  const { expandBulkRows } = await import('../dist/lib/milkBulk.js');
  const rows = expandBulkRows([{ 'Unit Code': 'B1', Date: '28/11/2026', Shift: 'AM', 'Fat %': 4, 'SNF %': 8, 'Quantity (L)': 10 }]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].Shift, 'AM');
  assert.equal(rows[0].__row, 2);
});
